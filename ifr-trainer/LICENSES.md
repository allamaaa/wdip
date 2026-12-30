# Licenses and data terms

## FAA data

| Data | Where in this repository | Terms |
| --- | --- | --- |
| CIFP (ARINC 424-18) | `data/extracts/cifp.txt`, `data/extracts/extract.json`, `public/navdata/` | FAA product, "not copyrighted under Title 17 U.S.C." (FAA CIFP Disclaimer, item 1) |
| NASR 28-Day Subscription | `data/extracts/nasr/`, `public/navdata/` | Work of the US Government, public domain (17 U.S.C. 105) |
| d-TPP charts and metafile | `data/extracts/plates/` (text only), `data/extracts/extract.json`, `data/overrides/` | Work of the US Government, public domain (17 U.S.C. 105) |

Addresses, dates and SHA-256 hashes of the original files: `data/sources.lock.json`.

## USGS and USDA data

| Data | Where in this repository | Terms |
| --- | --- | --- |
| 3D Elevation Program (3DEP), 1 arc-second | `public/scenery/v1/heights.json` (resampled, and fitted to the FAA elevations at the runways) | Public domain, USGS |
| National Agriculture Imagery Program (NAIP) orthoimagery, from the image service of The National Map | `public/scenery/v1/images/` (JPEG files as the service returned them) | Public domain, USGS and USDA Farm Service Agency |

Addresses, retrieval date and SHA-256 hashes: `data/scenery.lock.json`. The USGS asks for acknowledgement: the start screen names both sources.

The FAA requires products made from the CIFP to carry the following disclaimers (FAA CIFP Disclaimer, item 7):

> a. Under 10 U.S.C. 456, no civil action may be brought against the United States on the basis of the content of a
> navigational aid prepared or disseminated by the FAA.
>
> b. The CIFP product is provided "as is" and no warranty, express or implied, including, but not limited to the implied
> warranties of merchantability and fitness for particular purpose or arising by statue or otherwise in law or from a course
> of dealing or usage in trade, is made by the FAA as to the accuracy and functioning of the product.
>
> c. Neither the FAA nor its personnel will be liable for any claims, losses, or damages arising from or connected with the
> use of this product. The user agrees to hold harmless the United States Federal Aviation Administration. The user's sole
> and exclusive remedy is to stop using the CIFP product.

This project is for simulator practice only. Never use it for real-world navigation. The FAA does not endorse it.

## Software

Versions are pinned in `package.json`, and the complete dependency tree in `package-lock.json`.

| Package | Version | License | Used for | Shipped to the browser |
| --- | --- | --- | --- | --- |
| zod | 4.6.7 | MIT | Schema validation | yes |
| three | 0.187.0 | MIT | Drawing the view outside and the 3D cockpit, with `BufferGeometryUtils` and `RoomEnvironment` from its `examples/jsm` folder | yes |
| @0x62/jsbsim-wasm | 1.2.4-beta.4 | MIT for the TypeScript wrapper, LGPL-2.1 for the JSBSim WebAssembly file inside | Flight model | yes |
| typescript | 7.1.2 | Apache-2.0 | Type checking | no |
| vite | 8.4.6 | MIT | Production build | no |
| vitest | 5.1.2 | MIT | Tests | no |
| fast-xml-parser | 5.12.2 | MIT | d-TPP metafile and XLSX | no |
| fflate | 0.8.4 | MIT | ZIP archives | no |
| pdfjs-dist | 6.5.438 | Apache-2.0 | Text layer of the charts | no |
| geographiclib-geodesic | 2.2.0 | MIT | Independent reference in the geodesy tests | no |
| geotiff | 3.0.5 | MIT | Reading the USGS elevation files | no |
| @types/node | 22.20.8 | MIT | Type declarations | no |
| @types/three | 0.187.0 | MIT | Type declarations | no |

Indirect development dependencies are under MIT, Apache-2.0, ISC, BSD-3-Clause, Zlib, CC0-1.0 or MPL-2.0 (license fields of
`package-lock.json`). None of them is shipped.

JSBSim is used unchanged, as a separate `.wasm` file that can be replaced. Its license is in `public/licenses/LGPL-2.1.txt`. Source code:
<https://github.com/JSBSim-Team/jsbsim>. Build patches: in the source of the package, see its `package.json`.

## Aircraft model, textures, sounds

The aircraft files are modified copies from JSBSim 1.2.4 (PyPI package `jsbsim` 1.2.4), under LGPL-2.1. Each file lists its changes at the top.

| File in `public/aircraft/kestrel170/` | Original | SHA-256 of the original | Author |
| --- | --- | --- | --- |
| `kestrel170.xml` | `aircraft/c172p/c172p.xml` | `0af58c613f7bca7e1d85f4b2e178a4d7b0b14dda6d5f79b38c571d9911187aa4` | given as "Unknown" |
| `kestrel_engine.xml` | `engine/eng_io320.xml` | `0cedc1e356a7a572a175f351a4abb952ba91081219a37dc7192bce3a2181d8c6` | Ron Jensen |
| `kestrel_propeller.xml` | `engine/prop_75in2f.xml` | `6481edf1da940fdea5358913d226c3e25d3e6b8209b4805370258a9a65ca7403` | not given |

**The original aircraft file carries this note:** "this model is meant for educational and entertainment purposes only. This simulation
model is not endorsed by the manufacturer. This model is not to be sold." That is more restrictive than LGPL-2.1. It has to be clarified with
the JSBSim project before the simulator is ever sold.

### Cockpit model

The cabin in `public/cockpit/v1/` is made by this project's own code in `tools/cockpit/`: every shape, color, surface pattern and label is written there. The owner supplied
the cockpit files of an X-Plane model of a Cessna 172 as the example to follow, and stated on 2026-12-30 that they have permission to use it and will not sell the simulator.
Places, sizes and colors were measured from those files and rounded.

**None of those files, nor a part of one, is in this repository, in the build or on the progress website.** The repository is public, and the owner's permission does not
expressly cover handing the files on. Names, logos and part numbers of the manufacturers were left out: SPEC.md asks for a fictional aircraft without trade dress. The general
shape of the cabin and the arrangement of the panel do follow the example. If the simulator is ever sold or the project handed to others, check this with the author of the model.

There are no sound files. The gauges, runways, markings and lights are drawn by this project's own code, and the only textures are the photographs above. Every file added later must be listed here.
