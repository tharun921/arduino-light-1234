# Open CASCADE CAD kernel notices

The CAD import/export feature uses `occt-wasm` 5.27.0. Its TypeScript wrapper is licensed under MIT or Apache-2.0. Its WebAssembly build includes Open CASCADE Technology under LGPL-2.1-only with the Open CASCADE exception, and RapidJSON under MIT.

The application loads the WebAssembly kernel as a separate asset so it can be replaced. The complete license texts and the upstream source/build reference are included in this directory.

Upstream project: https://github.com/andymai/occt-wasm

The assembly STEP export converts the visible triangle geometry to a faceted boundary representation through Open CASCADE and writes STEP AP214 in millimeters. It preserves the assembled surface geometry, but it does not create editable analytic or parametric CAD features.
