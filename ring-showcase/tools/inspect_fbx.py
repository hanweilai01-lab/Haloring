"""Inspect the binary FBX scene graph supplied with the HaloRing variants."""

from pathlib import Path
import struct
import sys
import zlib

import numpy as np


ARRAY_TYPES = {
    "f": ("<f4", 4), "d": ("<f8", 8), "i": ("<i4", 4),
    "l": ("<i8", 8), "b": ("u1", 1), "c": ("u1", 1),
}


class Node:
    def __init__(self, name, props, children):
        self.name = name
        self.props = props
        self.children = children

    def child(self, name):
        return next((item for item in self.children if item.name == name), None)

    def all(self, name):
        return [item for item in self.children if item.name == name]


def parse_fbx(path):
    content = path.read_bytes()
    data = memoryview(content)
    version = struct.unpack_from("<I", data, 23)[0]
    if not content.startswith(b"Kaydara FBX Binary") or version >= 7500:
        raise ValueError("Expected a binary FBX before version 7500")

    def property_at(position):
        code = chr(data[position])
        position += 1
        scalar = {"Y": ("<h", 2), "C": ("<?", 1), "I": ("<i", 4),
                  "F": ("<f", 4), "D": ("<d", 8), "L": ("<q", 8)}
        if code in scalar:
            fmt, size = scalar[code]
            return struct.unpack_from(fmt, data, position)[0], position + size
        if code in ("S", "R"):
            length = struct.unpack_from("<I", data, position)[0]
            position += 4
            raw = bytes(data[position:position + length])
            return (raw.decode("utf-8", "replace") if code == "S" else raw), position + length
        if code in ARRAY_TYPES:
            count, encoding, length = struct.unpack_from("<III", data, position)
            position += 12
            raw = bytes(data[position:position + length])
            if encoding == 1:
                raw = zlib.decompress(raw)
            elif encoding != 0:
                raise ValueError(f"Unknown FBX array encoding {encoding}")
            dtype, width = ARRAY_TYPES[code]
            if len(raw) != count * width:
                raise ValueError(f"Wrong size for FBX {code} array")
            return np.frombuffer(raw, dtype=dtype), position + length
        raise ValueError(f"Unknown FBX property {code!r} at {position}")

    def node_at(position):
        end, count, _, name_length = struct.unpack_from("<IIIB", data, position)
        if end == 0:
            return None, position + 13
        position += 13
        name = bytes(data[position:position + name_length]).decode("utf-8", "replace")
        position += name_length
        props = []
        for _ in range(count):
            value, position = property_at(position)
            props.append(value)
        children = []
        while position < end - 13:
            child, position = node_at(position)
            if child is not None:
                children.append(child)
        return Node(name, props, children), end

    roots = []
    position = 27
    while position + 13 < len(data):
        node, position = node_at(position)
        if node is None:
            break
        roots.append(node)
    return roots


if __name__ == "__main__":
    roots = parse_fbx(Path(sys.argv[1]))
    print("ROOTS", [node.name for node in roots])
    objects = next(node for node in roots if node.name == "Objects")
    print("OBJECT TYPES", {name: len(objects.all(name)) for name in sorted({n.name for n in objects.children})})
    if "--detail" in sys.argv:
        geometry = objects.all("Geometry")[0]
        print("GEOMETRY", geometry.props[:3])
        for child in geometry.children:
            if child.name.startswith("LayerElement"):
                print("LAYER", child.name, [(item.name, [(v.shape if isinstance(v, np.ndarray) else v) for v in item.props[:1]]) for item in child.children])
        model = objects.all("Model")[1]
        props = model.child("Properties70")
        print("MODEL", model.props[:3], [(item.props[:4]) for item in props.all("P")])
        connections = next(node for node in roots if node.name == "Connections")
        print("CONNECTIONS", [item.props for item in connections.children[:15]])
        sys.exit(0)
    for obj in objects.children:
        if obj.name not in ("Geometry", "Model", "Material"):
            continue
        values = [str(value)[:90] for value in obj.props[:3]]
        print(obj.name, values, [(child.name, [str(v)[:55] for v in child.props[:1]]) for child in obj.children[:12]])
