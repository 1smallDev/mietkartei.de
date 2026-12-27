# Mitgelieferte Software

Mietkartei steht unter der AGPL-3.0. Der Android-Client und der Quellcode dieser Portierung liegen im Repository `1smallDev/mietkartei.de`. Die JavaScript-Abhängigkeiten sind in `app/package-lock.json` festgeschrieben. Ihre mitgelieferten Lizenzdateien liegen im App-Paket neben den jeweiligen Paketen.

Die Android-Laufzeit verwendet die in `android/scripts/runtime-lock.json` festgeschriebenen Binärpakete aus dem offiziellen Termux-Paketrepository. Dort finden sich die Paketpfade und SHA-256-Prüfsummen. Der Build ändert die Namen und Suchpfade der dynamisch eingebundenen Bibliotheken für das APK-Format.

- [Termux-Paketrezepte und Quellen](https://github.com/termux/termux-packages)
- [Node.js und dessen Lizenzhinweise](https://github.com/nodejs/node/tree/v24.24.0)
- [LLVM libc++](https://github.com/llvm/llvm-project/tree/main/libcxx)
- [OpenSSL](https://github.com/openssl/openssl/tree/openssl-4.1.1)
- [c-ares](https://github.com/c-ares/c-ares)
- [ICU](https://github.com/unicode-org/icu)
- [SQLite](https://www.sqlite.org/copyright.html)
- [zlib](https://zlib.net/)
