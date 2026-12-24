#!/usr/bin/env bash
# Builds vendor/projectm/, the second MilkDrop player, from projectM's own source,
# eidolarium.patch and player.cpp. Needs the Emscripten SDK (7.0.5) in PATH, CMake and Ninja.
#   tools/projectm/build.sh <an empty folder to work in>
# To play a changed projectM, change the source in that folder, run this again and
# copy your files over the ones in vendor/projectm/.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
work=${1:?Give a folder to work in}
version=4.1.8
eval_commit=e8c311e86f4d8c082e96e02b6a33525034eee6d4 # the projectm-eval that projectM 4.1.8 names
mkdir -p "$work"
cd "$work"
if [[ ! -d projectm ]]; then
  mkdir -p projectm.new
  curl -fsSL "https://codeload.github.com/projectM-visualizer/projectm/tar.gz/refs/tags/v$version" | tar xz -C projectm.new --strip 1
  curl -fsSL "https://codeload.github.com/projectM-visualizer/projectm-eval/tar.gz/$eval_commit" | tar xz -C projectm.new/vendor/projectm-eval --strip 1
  patch -d projectm.new -p1 < "$here/eidolarium.patch"
  mv projectm.new projectm
fi
emcmake cmake -G Ninja -S projectm -B build -DCMAKE_BUILD_TYPE=Release -DENABLE_SDL_UI=OFF -DBUILD_TESTING=OFF \
  -DENABLE_PLAYLIST=OFF -DCMAKE_CXX_FLAGS=-O2 -DCMAKE_C_FLAGS=-O2
ninja -C build
mkdir -p out
em++ -O2 -std=c++17 "$here/player.cpp" \
  -Iprojectm/src/libprojectM -Iprojectm/src/api/include -Iprojectm/vendor/projectm-eval -Iprojectm/vendor/projectm-eval/projectm-eval/api -Ibuild/src/api/include -Iprojectm/vendor/glm -Iprojectm/vendor \
  build/src/libprojectM/libprojectM-4.a build/vendor/projectm-eval/projectm-eval/libprojectM_eval.a \
  -sNO_DISABLE_EXCEPTION_CATCHING -sMIN_WEBGL_VERSION=2 -sMAX_WEBGL_VERSION=2 -sFULL_ES3 -sALLOW_MEMORY_GROWTH \
  -sSTACK_SIZE=1MB -sMODULARIZE -sEXPORT_ES6 -sENVIRONMENT=web -sFORCE_FILESYSTEM -sDYNAMIC_EXECUTION=0 \
  -sEXPORTED_FUNCTIONS=_malloc,_free -sEXPORTED_RUNTIME_METHODS=GL,FS,ccall,HEAPU8,getExceptionMessage \
  -o out/projectm.js
ls -l out
echo "Copy out/projectm.js and out/projectm.wasm to vendor/projectm/."
