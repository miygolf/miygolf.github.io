Files for the receipt scanner in the coach portal. They run on the phone; no paper is sent to a reading service.
Loaded only when something is scanned (portal/scan.js) and kept by portal/sw.js in the cache named in SCAN. After replacing a file, change that name.

tesseract.min.js, worker.min.js            tesseract.js 7.0.0        Apache-2.0  https://github.com/naptha/tesseract.js
tesseract-core-simd-lstm.wasm.js           tesseract.js-core 7.0.0   Apache-2.0  https://github.com/naptha/tesseract.js-core
eng.traineddata.gz                         @tesseract.js-data/eng    Apache-2.0 / MIT  https://github.com/tesseract-ocr/tessdata_best
pdf.min.mjs, pdf.worker.min.mjs            pdfjs-dist 6.5.438        Apache-2.0  https://github.com/mozilla/pdf.js
libheif.min.mjs                            libheif-js 1.23.7        LGPL-3.0    https://github.com/catdad-experiments/libheif-js  (unchanged; opens HEIC photos where the browser cannot)
wasm/                                      picture decoders used by PDF.js, licences next to them
