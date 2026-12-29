# Licenses and data terms

## FAA data

| Data | Where in this repository | Terms |
| --- | --- | --- |
| CIFP (ARINC 424-18) | `data/extracts/cifp.txt`, `data/extracts/extract.json`, `public/navdata/` | FAA product, "not copyrighted under Title 17 U.S.C." (FAA CIFP Disclaimer, item 1) |
| NASR 28-Day Subscription | `data/extracts/nasr/`, `public/navdata/` | Work of the US Government, public domain (17 U.S.C. 105) |
| d-TPP charts and metafile | `data/extracts/plates/` (text only), `data/extracts/extract.json`, `data/overrides/` | Work of the US Government, public domain (17 U.S.C. 105) |

Addresses, dates and SHA-256 hashes of the original files: `data/sources.lock.json`.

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
| typescript | 7.1.2 | Apache-2.0 | Type checking | no |
| vite | 8.4.6 | MIT | Production build | no |
| vitest | 5.1.2 | MIT | Tests | no |
| fast-xml-parser | 5.12.2 | MIT | d-TPP metafile and XLSX | no |
| fflate | 0.8.4 | MIT | ZIP archives | no |
| pdfjs-dist | 6.5.438 | Apache-2.0 | Text layer of the charts | no |
| geographiclib-geodesic | 2.2.0 | MIT | Independent reference in the geodesy tests | no |
| @types/node | 22.20.8 | MIT | Type declarations | no |

Indirect development dependencies are under MIT, Apache-2.0, ISC, BSD-3-Clause or MPL-2.0 (license fields of
`package-lock.json`). None of them is shipped.

## Aircraft model, textures, sounds

None yet. Every file added in a later milestone must be listed here.
