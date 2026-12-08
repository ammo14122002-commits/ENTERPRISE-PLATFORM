const fs = require('fs');
const path = require('path');

function extractText(xml) {
  let text = xml
    .replace(/<w:br[^>]*\/>/g, '\n')
    .replace(/<w:tab[^>]*\/>/g, '\t');
  const paragraphs = text.split(/<\/w:p>/);
  const result = [];
  for (const para of paragraphs) {
    const texts = para.match(/<w:t[^>]*>([^<]*)<\/w:t>/g) || [];
    const line = texts.map(t => t.replace(/<w:t[^>]*>/, '').replace(/<\/w:t>/, '')).join('');
    result.push(line.replace(/&amp;/g,'&').replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&quot;/g,'"').replace(/&apos;/g,"'"));
  }
  return result.join('\n');
}

// Also extract tables
function extractTables(xml) {
  const tables = [];
  const tableRegex = /<w:tbl>[\s\S]*?<\/w:tbl>/g;
  const tableMatches = xml.match(tableRegex) || [];
  for (const tbl of tableMatches) {
    const rows = tbl.match(/<w:tr[\s\S]*?<\/w:tr>/g) || [];
    const tableRows = [];
    for (const row of rows) {
      const cells = row.match(/<w:tc[\s\S]*?<\/w:tc>/g) || [];
      const cellTexts = cells.map(cell => {
        const texts = cell.match(/<w:t[^>]*>([^<]*)<\/w:t>/g) || [];
        return texts.map(t => t.replace(/<w:t[^>]*>/, '').replace(/<\/w:t>/, '')).join(' ');
      });
      tableRows.push(cellTexts.join(' | '));
    }
    tables.push(tableRows.join('\n'));
  }
  return tables;
}

const docs = [
  { src: 'docs/business-requirements/01_Customer_Application_Specification_AR.docx', out: 'docs/business-analysis/audit-source/01_Customer_Application_Specification_AR.txt', zip: 'docs/business-analysis/audit-source/doc1.zip' },
  { src: 'docs/business-requirements/02_Company_ERP_Specification_AR.docx', out: 'docs/business-analysis/audit-source/02_Company_ERP_Specification_AR.txt', zip: 'docs/business-analysis/audit-source/doc2.zip' },
  { src: 'docs/business-requirements/03_Field_Operations_Specification_AR.docx', out: 'docs/business-analysis/audit-source/03_Field_Operations_Specification_AR.txt', zip: 'docs/business-analysis/audit-source/doc3.zip' },
];

for (const d of docs) {
  // Copy docx to zip
  fs.copyFileSync(d.src, d.zip);
  // Extract zip manually using node's zlib
  // Actually, we need to unzip. Use child_process with powershell
  console.log(`Processing ${d.src}...`);
}
console.log('Copy done. Now need to extract zips.');
JSEOF
node /tmp/extract-docx.js 2>&1 || echo "failed"