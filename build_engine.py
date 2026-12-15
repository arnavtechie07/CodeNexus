import subprocess
import sys
import sysconfig
from pathlib import Path

import pybind11


def find_python_link_flags() -> list[str]:
    major, minor = sys.version_info.major, sys.version_info.minor

    for prefix in (Path(sys.base_prefix), Path(sys.prefix)):
        win_dll = prefix / f"python{major}{minor}.dll"
        if win_dll.exists():
            return [str(win_dll)]

    libs_dir = Path(sys.base_prefix) / "libs"
    win_lib = libs_dir / f"python{major}{minor}.lib"
    if win_lib.exists():
        return [f"-L{libs_dir}", f"-lpython{major}{minor}"]

    cfg_libdir = sysconfig.get_config_var("LIBDIR")
    if cfg_libdir:
        return [f"-L{cfg_libdir}", f"-lpython{major}.{minor}"]

    raise RuntimeError(f"Could not locate Python link library under {sys.base_prefix}")


def build() -> None:
    root = Path(__file__).resolve().parent
    py_inc = sysconfig.get_paths()["include"]
    pb_inc = pybind11.get_include()
    ext_suffix = sysconfig.get_config_var("EXT_SUFFIX") or ".pyd"

    out_path = root / "Backend" / f"codenexus_engine{ext_suffix}"

    cmd = [
        "g++",
        "-std=c++20",
        "-O3",
        "-shared",
        "-Wall",
        "-Wextra",
        "-DMS_WIN64",
        f"-I{root / 'Include'}",
        "-isystem", py_inc,
        "-isystem", pb_inc,
        str(root / "Source" / "GraphEngine.cpp"),
        str(root / "Source" / "bindings.cpp"),
        *find_python_link_flags(),
        "-static-libgcc",
        "-static-libstdc++",
        "-Wl,-Bstatic,--whole-archive",
        "-lwinpthread",
        "-Wl,--no-whole-archive,-Bdynamic",
        "-o", str(out_path),
    ]

    print("Compiling codenexus_engine...")
    print(" ".join(cmd))
    subprocess.run(cmd, check=True)
    print(f"\nBuilt: {out_path}")


if __name__ == "__main__":
    build()