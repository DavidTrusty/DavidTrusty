// Vendor bundle entry: DOCX rendering (docx-preview), ZIP (JSZip, for DOCX/ODT and DOCX export) and
// Compound File Binary parsing (cfb, for legacy .doc). Built into public/assets/vendor/doclibs/.
import JSZip from 'jszip';
import { renderAsync } from 'docx-preview';
import * as CFB from 'cfb';
export { JSZip, renderAsync, CFB };
