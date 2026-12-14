# Arduino Light Lab — Overleaf paper source

This IEEE conference-style LaTeX revision follows the section order and subject of the paper supplied by the authors, with targeted corrections based on the five comments from the instructor. It retains the traffic-management focus and places the two supplied website images beside the relevant text.

## Included files

- `main.tex` — manuscript source; set this as the Overleaf main document.
- `references.bib` — cited papers and product/core documentation.
- `figures/traffic-circuit.png` — compact one-column crop of the traffic circuit workspace.
- `figures/traffic-running.png` — compact one-column crop of the running four-way traffic environment.

The full submitted screenshots are preserved in the project workspace at `research/figures/submitted_originals/`. The circuit image is a viewport crop, so the manuscript also includes a pin-map table. Both figures are kept to one column, about 3.5 in wide, with a 2.0 in maximum height and their aspect ratios preserved.

## Instructor comments addressed

1. Experimental validation: the screenshots are described as qualitative evidence; no accuracy or hardware-comparison values are invented. A validation protocol lists measurements that remain pending.
2. Research novelty: the contribution is described as integrating a pre-build circuit workflow, component guidance, and scenario environments, not as a new emulator or AI method.
3. Timer inconsistencies: Timer0 overflow arithmetic and the current fractional-time limitation are explained. Timer1's 20 ms pulse calculation, servo calibration range, and unresolved waveform validation are stated.
4. Simulator comparisons: unsupported ranking and component-count claims were removed. A reproducible matched-comparison method is proposed for future work.
5. Proposed features: ESP32 compilation is separated from ESP32 browser execution. The offline guide is separated from the optional local generative tutor. Cloud/app paths from the earlier draft are not claimed as implemented results.

## Build in Overleaf

1. Upload `Arduino_Light_Lab_Overleaf.zip` using **New Project → Upload Project**.
2. Confirm `main.tex` is the main document.
3. Compile with pdfLaTeX or the project default. The package uses `IEEEtran` and IEEE BibTeX style.
4. Replace the bracketed affiliation and email fields with verified author details before submission.

## Image placement

The traffic circuit image appears in the traffic demonstrator section after the default pin map. The running scene appears immediately after it. Each is a one-column figure with its caption below. This keeps the screenshots from taking up a full page while leaving the exact wiring available in the table.
