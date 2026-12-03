"""Convert the supplied, mesh-only HaloRing FBX variants into compact GLBs.

The input scenes contain fixed polygon meshes, vertex normals and optional UVs.
The page assigns its own materials, so FBX material and animation data are not
needed in the browser asset.
"""

from pathlib import Path
import json
import math
import struct
import sys

import numpy as np

from inspect_fbx import parse_fbx


SOURCE = Path(r"D:\HWL\Haloface\rings")
DESTINATION = Path(r"D:\戒指网页\ring-showcase\dist\assets")
VARIANTS = (
    "HALORING_Ring_Brushed_Gold",
    "HALORING_Ring_Brushed_Silver",
    "HALORING_Ring_White_Ceramic",
)


def mesh_arrays(geometry):
    points = geometry.child("Vertices").props[0].reshape((-1, 3))
    polygon_indices = geometry.child("PolygonVertexIndex").props[0]
    normal_layer = geometry.child("LayerElementNormal")
    normal_values = normal_layer.child("Normals").props[0].reshape((-1, 3))
    normal_indices_node = normal_layer.child("NormalsIndex")
    normal_indices = normal_indices_node.props[0] if normal_indices_node else None
    normals_by_point = normal_layer.child("MappingInformationType").props[0] == "ByVertice"

    uv_layer = geometry.child("LayerElementUV")
    uv_values = uv_layer.child("UV").props[0].reshape((-1, 2)) if uv_layer else None
    uv_indices_node = uv_layer.child("UVIndex") if uv_layer else None
    uv_indices = uv_indices_node.props[0] if uv_indices_node else None

    vertex_lookup = {}
    positions = []
    normals = []
    uvs = []
    triangles = []
    polygon = []

    for corner, raw_index in enumerate(polygon_indices):
        point_index = int(raw_index if raw_index >= 0 else -raw_index - 1)
        normal_source = point_index if normals_by_point else corner
        normal_index = int(normal_indices[normal_source]) if normal_indices is not None else normal_source
        uv_index = int(uv_indices[corner]) if uv_indices is not None else corner if uv_layer else -1
        key = (point_index, normal_index, uv_index)
        vertex_index = vertex_lookup.get(key)
        if vertex_index is None:
            vertex_index = len(positions)
            vertex_lookup[key] = vertex_index
            positions.append(points[point_index])
            normals.append(normal_values[normal_index])
            if uv_layer:
                uv = uv_values[uv_index]
                uvs.append((uv[0], 1 - uv[1]))
        polygon.append(vertex_index)
        if raw_index < 0:
            for index in range(1, len(polygon) - 1):
                triangles.extend((polygon[0], polygon[index], polygon[index + 1]))
            polygon.clear()
    if polygon or not triangles:
        raise ValueError(f"Invalid polygon list in {geometry.props[1]}")

    return (
        np.asarray(positions, dtype="<f4"),
        np.asarray(normals, dtype="<f4"),
        np.asarray(uvs, dtype="<f4") if uv_layer else None,
        np.asarray(triangles, dtype="<u2" if len(positions) <= 65535 else "<u4"),
    )


def convert(source, destination):
    roots = parse_fbx(source)
    objects = next(node for node in roots if node.name == "Objects")
    geometries = objects.all("Geometry")
    document = {
        "asset": {"version": "2.0", "generator": "HaloRing mesh converter"},
        "scene": 0,
        "scenes": [{"nodes": [0]}],
        "nodes": [{
            "name": source.stem,
            "rotation": [math.sqrt(0.5), 0, 0, -math.sqrt(0.5)],
            "scale": [0.1, 0.1, 0.1],
            "children": list(range(1, len(geometries) + 1)),
        }],
        "meshes": [], "accessors": [], "bufferViews": [],
    }
    binary = bytearray()

    def accessor(values, component_type, kind, bounds=False):
        while len(binary) % 4:
            binary.append(0)
        offset = len(binary)
        binary.extend(values.tobytes())
        view_index = len(document["bufferViews"])
        document["bufferViews"].append({"buffer": 0, "byteOffset": offset, "byteLength": values.nbytes})
        result = {"bufferView": view_index, "componentType": component_type,
                  "count": len(values), "type": kind}
        if bounds:
            result["min"] = values.min(axis=0).tolist()
            result["max"] = values.max(axis=0).tolist()
        index = len(document["accessors"])
        document["accessors"].append(result)
        return index

    for geometry in geometries:
        positions, normals, uvs, indices = mesh_arrays(geometry)
        attributes = {
            "POSITION": accessor(positions, 5126, "VEC3", True),
            "NORMAL": accessor(normals, 5126, "VEC3"),
        }
        if uvs is not None:
            attributes["TEXCOORD_0"] = accessor(uvs, 5126, "VEC2")
        primitive = {"attributes": attributes,
                     "indices": accessor(indices, 5123 if indices.dtype.itemsize == 2 else 5125, "SCALAR")}
        name = geometry.props[1].split("\x00", 1)[0].removesuffix("_Mesh")
        mesh_index = len(document["meshes"])
        document["meshes"].append({"name": name, "primitives": [primitive]})
        document["nodes"].append({"name": name, "mesh": mesh_index})
        print(f"  {name}: {len(positions)} vertices, {len(indices) // 3} triangles", flush=True)

    document["buffers"] = [{"byteLength": len(binary)}]
    metadata = json.dumps(document, separators=(",", ":")).encode("utf-8")
    metadata += b" " * (-len(metadata) % 4)
    binary.extend(b"\0" * (-len(binary) % 4))
    destination.write_bytes(
        struct.pack("<4sII", b"glTF", 2, 12 + 8 + len(metadata) + 8 + len(binary))
        + struct.pack("<I4s", len(metadata), b"JSON") + metadata
        + struct.pack("<I4s", len(binary), b"BIN\0") + binary
    )
    print(f"Converted {destination.name}: {destination.stat().st_size} bytes", flush=True)


if __name__ == "__main__":
    names = sys.argv[1:] or VARIANTS
    for variant in names:
        convert(SOURCE / f"{variant}.fbx", DESTINATION / f"{variant}.glb")
