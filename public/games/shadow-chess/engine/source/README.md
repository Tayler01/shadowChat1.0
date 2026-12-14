# Stockfish corresponding source

Shadow Chess uses unmodified Stockfish.js 19.0.1 lite single-threaded worker artifacts. On December 10, 2026, both installed artifacts matched the SHA-256 digests and sizes published by the upstream GitHub release. See `release-verification.json`.

- Upstream release: https://github.com/nmrugg/stockfish.js/releases/tag/v19.0.1
- Source archive: `stockfish-js-v19.0.1.zip`, downloaded from https://codeload.github.com/nmrugg/stockfish.js/zip/refs/tags/v19.0.1
- Archive SHA-256: `69a927af9134b98988da3ce45f742d880544f9a1d230a8e06840e590f78fb82c`
- Required lite neural network: `nn-61e7af4bb97d.nnue`, downloaded from the upstream source script's endpoint https://tests.stockfishchess.org/api/nn/nn-61e7af4bb97d.nnue
- Network SHA-256: `61e7af4bb97d51eeeb25d322916f86513b5cd3a827ce189c98c6e31946f99e5b` (matches the source's required name).

The archive includes C++ source, Emscripten glue, build.js, Makefile, GPL copying terms and AUTHORS. The network is provided separately because it is fetched by the upstream build rather than included in the Git archive. Upstream documents Emscripten 6.0.9; build with `node build.js --single-threaded --lite -f` after placing the matching network in `src/`. Its npm build script is `npm run build-single-lite`. The exact upstream README is included in the archive.

No engine code has been modified. The engine runs in a separate classic Web Worker speaking UCI. Download the [source archive](stockfish-js-v19.0.1.zip), [matching network](nn-61e7af4bb97d.nnue) and [GPL license](../COPYING.txt).
