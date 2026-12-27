#!/usr/bin/env python3
"""Bundle the self-hosted application and its pinned Android Node runtime."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import zipfile

ANDROID = Path(__file__).resolve().parents[1]
ROOT = ANDROID.parent
APP = ROOT / "app"
GENERATED = ANDROID / "app" / "build" / "offline"
PACKAGE_ROOT = Path("data/data/com.termux/files/usr")
MIRROR = "https://packages.termux.dev/apt/termux-main/"
ABIS = {"aarch64": "arm64-v8a", "x86_64": "x86_64"}
LIBRARIES = {
    "libz.so.1": "libmietkartei_z.so",
    "libcares.so": "libmietkartei_cares.so",
    "libsqlite3.so": "libmietkartei_sqlite.so",
    "libssl.so.4": "libmietkartei_ssl.so",
    "libcrypto.so.4": "libmietkartei_crypto.so",
    "libicuuc.so.79": "libmietkartei_icuuc.so",
    "libicui18n.so.79": "libmietkartei_icui18n.so",
    "libicudata.so.79": "libmietkartei_icudata.so",
    "libc++_shared.so": "libmietkartei_cxx.so",
}
SYSTEM_LIBRARIES = {"libc.so", "libm.so", "libdl.so", "liblog.so"}


def run(*arguments, **kwargs):
    return subprocess.run(arguments, check=True, **kwargs)


def digest(path):
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def native_runtime(architecture, records, cache, patchelf):
    cache = cache / architecture
    cache.mkdir(parents=True, exist_ok=True)
    unpacked = cache / "root"
    for package, record in records.items():
        archive = cache / f"{package}.deb"
        if not archive.exists() or digest(archive) != record["sha256"]:
            run("curl", "-fsSL", "--retry", "2", MIRROR + record["path"], "-o", str(archive))
        if digest(archive) != record["sha256"]:
            raise ValueError(f"Package checksum mismatch: {record['path']}")
        run("dpkg-deb", "-x", str(archive), str(unpacked))

    source = unpacked / PACKAGE_ROOT
    destination = GENERATED / "jniLibs" / ABIS[architecture]
    destination.mkdir(parents=True, exist_ok=True)
    files = [(source / "bin/node", destination / "libmietkartei_node.so", False)]
    files += [
        (source / "lib" / old, destination / new, True) for old, new in LIBRARIES.items()
    ]
    for original, output, is_library in files:
        shutil.copyfile(original, output)
        output.chmod(0o755)
        needed = run(patchelf, "--print-needed", str(output), capture_output=True, text=True)
        for dependency in needed.stdout.splitlines():
            if dependency in LIBRARIES:
                run(patchelf, "--replace-needed", dependency, LIBRARIES[dependency], str(output))
            elif dependency not in SYSTEM_LIBRARIES:
                raise ValueError(f"Unknown runtime dependency: {dependency}")
        if is_library:
            run(patchelf, "--set-soname", output.name, str(output))
        run(patchelf, "--set-rpath", "$ORIGIN", str(output))

    return source / "share/doc"


def prepare_web(stage):
    run("npm", "run", "build", cwd=APP, env={**os.environ, "MIETKARTEI_ANDROID": "1"})
    shutil.copytree(APP / "build", stage / "build")
    for name in ("package.json", "package-lock.json"):
        shutil.copyfile(APP / name, stage / name)
    run("npm", "ci", "--omit=dev", "--ignore-scripts", "--no-audit", "--no-fund", cwd=stage)
    shutil.copyfile(ANDROID / "server/standalone.mjs", stage / "standalone.mjs")
    (stage / "drizzle/meta").mkdir(parents=True)
    shutil.copyfile(APP / "drizzle/meta/_journal.json", stage / "drizzle/meta/_journal.json")
    for migration in (APP / "drizzle").glob("*.sql"):
        shutil.copyfile(migration, stage / "drizzle" / migration.name)


def bundle(stage, runtime_docs):
    assets = GENERATED / "assets"
    assets.mkdir(parents=True, exist_ok=True)
    licenses = assets / "licenses"
    licenses.mkdir(exist_ok=True)
    shutil.copyfile(ROOT / "LICENSE", licenses / "mietkartei-AGPL-3.0.txt")
    shutil.copyfile(ANDROID / "RUNTIME-NOTICES.md", licenses / "RUNTIME-NOTICES.md")
    for path in (ANDROID / "licenses").glob("*.txt"):
        shutil.copyfile(path, licenses / path.name)
    for path in runtime_docs.glob("*/*"):
        if path.is_file() and path.parent.name != "libicu" and re.match(
            r"^(license|copyright|notice)", path.name, re.IGNORECASE
        ):
            shutil.copyfile(path, licenses / f"{path.parent.name}-{path.name}")
    archive = assets / "mietkartei.zip"
    with zipfile.ZipFile(archive, "w", zipfile.ZIP_DEFLATED) as output:
        for path in sorted(stage.rglob("*")):
            if path.is_file() and not path.is_symlink() and path.suffix != ".map":
                output.write(path, path.relative_to(stage).as_posix())
    (assets / "bundle-version.txt").write_text(digest(archive), encoding="utf-8")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--runtime-cache", type=Path, default=ANDROID / "build/runtime-cache")
    parser.add_argument("--patchelf", default="patchelf")
    options = parser.parse_args()
    lock = json.loads((ANDROID / "scripts/runtime-lock.json").read_text(encoding="utf-8"))
    shutil.rmtree(GENERATED, ignore_errors=True)
    stage = GENERATED / "server"
    stage.mkdir(parents=True)
    docs = native_runtime("aarch64", lock["aarch64"], options.runtime_cache, options.patchelf)
    native_runtime("x86_64", lock["x86_64"], options.runtime_cache, options.patchelf)
    prepare_web(stage)
    bundle(stage, docs)


if __name__ == "__main__":
    main()
