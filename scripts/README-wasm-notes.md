# WASM Build Notes (placeholders)

- Use the official `emscripten/emsdk` Docker image to build `busybox` static to `busybox.wasm`.
- Similarly build `darkhttpd` to `darkhttpd.wasm`.
- Wire WASI/EMSCRIPTEN syscalls for sockets to message passing handled by the Service Worker.
