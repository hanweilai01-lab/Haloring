"""Pack a self-contained glTF into a single GLB for local web delivery."""

import argparse
import base64
import json
import struct
from pathlib import Path


def pad(data, fill):
    return data + fill * ((-len(data)) % 4)


def pack(source, destination):
    document = json.loads(source.read_text(encoding="utf-8"))
    binary = bytearray()
    offsets = []
    for buffer in document["buffers"]:
        uri = buffer["uri"]
        if not uri.startswith("data:") or ";base64," not in uri:
            raise ValueError("Only embedded base64 buffers are supported")
        payload = base64.b64decode(uri.split(",", 1)[1])
        if len(payload) != buffer["byteLength"]:
            raise ValueError("Embedded buffer length does not match glTF metadata")
        offsets.append(len(binary))
        binary.extend(pad(payload, b"\0"))
    for view in document["bufferViews"]:
        view["byteOffset"] = offsets[view["buffer"]] + view.get("byteOffset", 0)
        view["buffer"] = 0
    document["buffers"] = [{"byteLength": len(binary)}]
    metadata = pad(json.dumps(document, separators=(",", ":")).encode("utf-8"), b" ")
    length = 12 + 8 + len(metadata) + 8 + len(binary)
    with destination.open("wb") as output:
        output.write(struct.pack("<4sII", b"glTF", 2, length))
        output.write(struct.pack("<I4s", len(metadata), b"JSON"))
        output.write(metadata)
        output.write(struct.pack("<I4s", len(binary), b"BIN\0"))
        output.write(binary)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("source", type=Path)
    parser.add_argument("destination", type=Path)
    args = parser.parse_args()
    pack(args.source, args.destination)
