// A small presentation made by hand: three slides, one of them hidden.
const P = 'xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
const T = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/';
const rels = (...list) => `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${list.map(([id, type, target]) => `<Relationship Id="${id}" Type="${T + type}" Target="${target}"/>`).join('')}</Relationships>`;
const box = (x, y, w, h) => `<a:xfrm><a:off x="${x}" y="${y}"/><a:ext cx="${w}" cy="${h}"/></a:xfrm>`;
const words = (text, props = '') => text.split('\n').map((t) => `<a:p><a:r><a:rPr ${props}/><a:t>${t}</a:t></a:r></a:p>`).join('');
const title = (text) => `<p:sp><p:nvSpPr><p:cNvPr id="2" name="t"/><p:cNvSpPr/><p:nvPr><p:ph type="title"/></p:nvPr></p:nvSpPr><p:spPr/><p:txBody><a:bodyPr/><a:p><a:r><a:t>${text}</a:t></a:r></a:p></p:txBody></p:sp>`;
const slide = (inside, { ground = '', more = '', attrs = '' } = {}) => `<p:sld ${P} ${attrs}><p:cSld>${ground}<p:spTree>${inside}</p:spTree></p:cSld>${more}</p:sld>`;
const solid = (c) => `<a:solidFill>${c}</a:solidFill>`;

export const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
export function deckEntries() {
  const files = {
    '_rels/.rels': rels(['r1', 'officeDocument', 'ppt/presentation.xml']),
    'ppt/presentation.xml': `<p:presentation ${P}><p:sldIdLst><p:sldId id="256" r:id="s1"/><p:sldId id="257" r:id="s2"/><p:sldId id="258" r:id="s3"/></p:sldIdLst><p:sldSz cx="9144000" cy="5143500"/></p:presentation>`,
    'ppt/_rels/presentation.xml.rels': rels(['s1', 'slide', 'slides/slide1.xml'], ['s2', 'slide', 'slides/slide2.xml'], ['s3', 'slide', 'slides/slide3.xml']),
    'ppt/slides/slide1.xml': slide(
      title('Hello &amp; welcome') + `<p:sp><p:nvSpPr><p:cNvPr id="3" name="b"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr>${box(0, 2571750, 4572000, 2571750)}<a:prstGeom prst="rect"/>${solid('<a:schemeClr val="accent1"/>')}</p:spPr></p:sp>`,
      { ground: `<p:bg><p:bgPr>${solid('<a:srgbClr val="102030"/>')}</p:bgPr></p:bg>` },
    ),
    'ppt/slides/_rels/slide1.xml.rels': rels(['l', 'slideLayout', '../slideLayouts/slideLayout1.xml'], ['n', 'notesSlide', '../notesSlides/notesSlide1.xml']),
    'ppt/slides/slide2.xml': slide(title('Never seen'), { attrs: 'show="0"' }),
    'ppt/slides/_rels/slide2.xml.rels': rels(['l', 'slideLayout', '../slideLayouts/slideLayout1.xml']),
    'ppt/slides/slide3.xml': slide(
      `<p:pic><p:nvPicPr><p:cNvPr id="4" name="p"/><p:cNvPicPr/><p:nvPr/></p:nvPicPr><p:blipFill><a:blip r:embed="i"/><a:stretch><a:fillRect/></a:stretch></p:blipFill><p:spPr>${box(4572000, 0, 4572000, 5143500)}<a:prstGeom prst="rect"/></p:spPr></p:pic>` +
        `<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="5" name="c"/><p:cNvGraphicFramePr/><p:nvPr/></p:nvGraphicFramePr><p:xfrm><a:off x="0" y="0"/><a:ext cx="100000" cy="100000"/></p:xfrm><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/chart"/></a:graphic></p:graphicFrame>`,
      { more: '<p:transition advTm="7500"/>' },
    ),
    'ppt/slides/_rels/slide3.xml.rels': rels(['l', 'slideLayout', '../slideLayouts/slideLayout1.xml'], ['i', 'image', '../media/image1.png']),
    'ppt/notesSlides/notesSlide1.xml': `<p:notes ${P}><p:cSld><p:spTree><p:sp><p:nvSpPr><p:cNvPr id="2" name="n"/><p:cNvSpPr/><p:nvPr><p:ph type="body" idx="1"/></p:nvPr></p:nvSpPr><p:spPr/><p:txBody><a:bodyPr/>${words('Smile.\nWait for the light.')}</p:txBody></p:sp></p:spTree></p:cSld></p:notes>`,
    'ppt/slideLayouts/slideLayout1.xml': `<p:sldLayout ${P}><p:cSld><p:spTree><p:sp><p:nvSpPr><p:cNvPr id="2" name="t"/><p:cNvSpPr/><p:nvPr><p:ph type="title"/></p:nvPr></p:nvSpPr><p:spPr>${box(457200, 205979, 8229600, 857250)}</p:spPr><p:txBody><a:bodyPr/>${words('Click')}</p:txBody></p:sp></p:spTree></p:cSld></p:sldLayout>`,
    'ppt/slideLayouts/_rels/slideLayout1.xml.rels': rels(['m', 'slideMaster', '../slideMasters/slideMaster1.xml']),
    'ppt/slideMasters/slideMaster1.xml': `<p:sldMaster ${P}><p:cSld><p:spTree/></p:cSld><p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1"/><p:txStyles><p:titleStyle><a:lvl1pPr algn="ctr"><a:defRPr sz="4400">${solid('<a:schemeClr val="bg1"/>')}</a:defRPr></a:lvl1pPr></p:titleStyle></p:txStyles></p:sldMaster>`,
    'ppt/slideMasters/_rels/slideMaster1.xml.rels': rels(['t', 'theme', '../theme/theme1.xml']),
    'ppt/theme/theme1.xml': `<a:theme ${P}><a:themeElements><a:clrScheme name="x"><a:accent1><a:srgbClr val="FF0000"/></a:accent1></a:clrScheme><a:fontScheme name="x"><a:majorFont><a:latin typeface="Arial"/></a:majorFont><a:minorFont><a:latin typeface="Arial"/></a:minorFont></a:fontScheme></a:themeElements></a:theme>`,
    'ppt/media/image1.png': PNG,
  };
  return Object.entries(files).map(([name, data]) => ({ name, blob: new Blob([data]) }));
}
