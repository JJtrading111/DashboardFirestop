import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const require=createRequire(import.meta.url);
export const pdfLibrary=require('pdf-lib');
export const agreementFontkit=require('@pdf-lib/fontkit');
export const agreementFont=readFileSync(new URL('../templates/NotoSans-Regular.ttf',import.meta.url));
export const builtInAgreement=readFileSync(new URL('../templates/flameworks-overeenkomst.pdf',import.meta.url));
