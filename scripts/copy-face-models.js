const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const packageRoot = path.join(root, "node_modules", "@vladmandic", "face-api");
const vendorDirectory = path.join(root, "vendor");
const modelDirectory = path.join(root, "models");
const files = [
    "tiny_face_detector_model-weights_manifest.json",
    "tiny_face_detector_model.bin",
    "face_landmark_68_tiny_model-weights_manifest.json",
    "face_landmark_68_tiny_model.bin",
    "face_recognition_model-weights_manifest.json",
    "face_recognition_model.bin"
];

fs.mkdirSync(vendorDirectory, { recursive: true });
fs.mkdirSync(modelDirectory, { recursive: true });
fs.copyFileSync(
    path.join(packageRoot, "dist", "face-api.js"),
    path.join(vendorDirectory, "face-api.js")
);
for (const file of files) {
    fs.copyFileSync(path.join(packageRoot, "model", file), path.join(modelDirectory, file));
}
console.log("Prepared the local face-recognition library and model files.");
