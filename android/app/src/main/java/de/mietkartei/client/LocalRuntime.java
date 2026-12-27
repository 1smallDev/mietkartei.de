package de.mietkartei.client;

import android.content.Context;
import android.content.SharedPreferences;

import java.io.BufferedReader;
import java.io.File;
import java.io.IOException;
import java.io.InputStreamReader;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.security.SecureRandom;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.TimeUnit;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;

final class LocalRuntime {
    record Connection(String origin, String cookie, Process process) {}

    private static CompletableFuture<Connection> startup;

    static synchronized CompletableFuture<Connection> connect(Context context) {
        if (startup == null || startup.isCompletedExceptionally()
                || (startup.isDone() && !startup.join().process().isAlive())) {
            Context application = context.getApplicationContext();
            startup = CompletableFuture.supplyAsync(() -> {
                try {
                    return start(application);
                } catch (Exception exception) {
                    throw new IllegalStateException("Local Mietkartei startup failed", exception);
                }
            });
        }
        return startup;
    }

    private static Connection start(Context context) throws Exception {
        File webRoot = installBundle(context);
        File data = new File(context.getFilesDir(), "mietkartei-data");
        Files.createDirectories(data.toPath());
        int port = localPort(context);
        String token = newToken();
        File libraries = new File(context.getApplicationInfo().nativeLibraryDir);
        ProcessBuilder builder = new ProcessBuilder(
                new File(libraries, "libmietkartei_node.so").getAbsolutePath(), "standalone.mjs");
        builder.directory(webRoot).redirectErrorStream(true);
        var environment = builder.environment();
        environment.put("LD_LIBRARY_PATH", libraries.getAbsolutePath());
        environment.put("HOME", data.getAbsolutePath());
        environment.put("TMPDIR", context.getCacheDir().getAbsolutePath());
        environment.put("DATABASE_PATH", new File(data, "mietkartei.db").getAbsolutePath());
        environment.put("PORT", Integer.toString(port));
        environment.put("MIETKARTEI_DEVICE_TOKEN", token);
        environment.put("TOTP_KEY_SECRET", localAuthenticatorKey(context));
        Process process = builder.start();
        CompletableFuture<Void> ready = new CompletableFuture<>();
        Thread outputReader = new Thread(() -> {
            try (BufferedReader output = new BufferedReader(new InputStreamReader(
                    process.getInputStream(), StandardCharsets.UTF_8))) {
                String line;
                while ((line = output.readLine()) != null) {
                    if (line.equals("mietkartei:ready")) ready.complete(null);
                }
                ready.completeExceptionally(new IOException("Local process exited before startup"));
            } catch (IOException exception) {
                ready.completeExceptionally(exception);
            }
        }, "mietkartei-runtime");
        outputReader.setDaemon(true);
        outputReader.start();
        try {
            ready.get(35, TimeUnit.SECONDS);
            return new Connection("http://localhost:" + port, "mietkartei_device=" + token, process);
        } catch (Exception exception) {
            process.destroy();
            throw exception;
        }
    }

    private static int localPort(Context context) throws IOException {
        SharedPreferences preferences = context.getSharedPreferences("offline", Context.MODE_PRIVATE);
        int existing = preferences.getInt("port", 0);
        if (existing != 0) return existing;
        try (ServerSocket socket = new ServerSocket(0, 1, InetAddress.getByName("127.0.0.1"))) {
            int port = socket.getLocalPort();
            if (!preferences.edit().putInt("port", port).commit()) {
                throw new IOException("Could not save local endpoint");
            }
            return port;
        }
    }

    private static String localAuthenticatorKey(Context context) throws IOException {
        SharedPreferences preferences = context.getSharedPreferences("offline", Context.MODE_PRIVATE);
        String existing = preferences.getString("authenticator-key", null);
        if (existing != null) return existing;
        String key = newToken();
        if (!preferences.edit().putString("authenticator-key", key).commit()) {
            throw new IOException("Could not save local authenticator key");
        }
        return key;
    }

    private static String newToken() {
        byte[] bytes = new byte[32];
        new SecureRandom().nextBytes(bytes);
        char[] result = new char[64];
        String hex = "0123456789abcdef";
        for (int i = 0; i < bytes.length; i++) {
            result[i * 2] = hex.charAt((bytes[i] & 0xFF) >>> 4);
            result[i * 2 + 1] = hex.charAt(bytes[i] & 0x0F);
        }
        return new String(result);
    }

    private static File installBundle(Context context) throws IOException {
        String version;
        try (BufferedReader asset = new BufferedReader(new InputStreamReader(
                context.getAssets().open("bundle-version.txt"), StandardCharsets.US_ASCII))) {
            version = asset.readLine();
        }
        if (version == null || !version.matches("[0-9a-f]{64}")) {
            throw new IOException("Invalid application bundle version");
        }
        File bundleRoot = new File(context.getFilesDir(), "bundles");
        File target = new File(bundleRoot, version);
        File marker = new File(target, ".complete");
        if (!marker.exists()) {
            Files.createDirectories(target.toPath());
            try (ZipInputStream archive = new ZipInputStream(context.getAssets().open("mietkartei.zip"))) {
                ZipEntry entry;
                while ((entry = archive.getNextEntry()) != null) {
                    File file = new File(target, entry.getName());
                    if (!file.getCanonicalPath().startsWith(target.getCanonicalPath() + File.separator)) {
                        throw new IOException("Invalid path in application bundle");
                    }
                    if (entry.isDirectory()) {
                        Files.createDirectories(file.toPath());
                    } else {
                        Files.createDirectories(file.getParentFile().toPath());
                        Files.copy(archive, file.toPath(), java.nio.file.StandardCopyOption.REPLACE_EXISTING);
                    }
                }
            }
            Files.createFile(marker.toPath());
        }
        File[] bundles = bundleRoot.listFiles();
        if (bundles != null) {
            for (File old : bundles) {
                if (!target.equals(old)) removeBundle(old);
            }
        }
        return target;
    }

    private static void removeBundle(File path) {
        File[] files = path.listFiles();
        if (files != null) {
            for (File file : files) removeBundle(file);
        }
        path.delete();
    }
}
