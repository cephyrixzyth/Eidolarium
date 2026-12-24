// Real projectors for the Plan page's catalogue. Every figure comes from the
// maker's own page or data sheet named in `source`, read on the date below, and
// nothing is filled in by guess: what a maker does not say is in `missing`.
// Light is in ANSI lumens where the maker gives them (`measured` says otherwise).
export const MODELS_READ = '2026-12-24';

// Imaging chip width in metres from its diagonal in inches and its shape.
const chip = (inches, wide, high) => Math.round(((inches * 0.0254 * wide) / Math.hypot(wide, high)) * 1e5) / 1e5;
const size = (w, h, d) => ({ bodyW: w / 1000, bodyH: h / 1000, bodyD: d / 1000 });
const shift = (up, side) => ({ shiftUp: up, shiftDown: up, shiftLeft: side, shiftRight: side });
const NO_SHIFT = { shift: shift(0, 0), missing: ['lens shift in picture heights: the figure here is 0, so look it up for your lens'] };
const WUXGA = { pxW: 1920, pxH: 1200 }, UHD = { pxW: 3840, pxH: 2160 }, UHD_TALL = { pxW: 3840, pxH: 2400 };
const row = (brand, name, source, figures, lenses, { missing = [], measured = 'ANSI' } = {}) => ({ kind: 'projector', brand, name, light: 'Laser', source, lenses, missing, measured, figures });

const EPSON_2010 = 'https://files.support.epson.com/pdf/specs/specifications_ebpu2010series_en_r106.pdf';
const PANASONIC = 'https://docs.connect.panasonic.com/projector/';
const TLD = [[0.37, 0.37], [0.65, 0.85], [0.8, 1.16], [1.25, 1.6], [1.5, 2], [2, 2.8], [2.8, 4.5], [4.5, 7.5], [7.5, 11.5]];
const RQ35 = [[0.37, 0.37], [0.645, 0.85], [0.77, 0.933], [0.924, 1.28], [1.26, 1.72], [1.67, 2.41], [2.4, 4.66], [4.61, 7.41], [7.34, 13.8]];
const RQ25 = [[0.447, 0.447], [0.779, 1.03], [0.924, 1.12], [1.12, 1.55], [1.52, 2.07], [2, 2.9], [2.88, 5.61], [5.54, 8.9], [8.83, 16.6]];

export const MODELS = [
  row('Barco', 'G62-W14', 'https://www.barco.com/en/product/g62-w14', { ...WUXGA, lumens: 11500, ...NO_SHIFT.shift, ...size(484, 195, 529), weight: 22.7, power: 970 }, [[0.36, 0.36], [0.37, 0.4], [0.65, 0.75], [0.75, 0.95], [0.95, 1.22], [1.22, 1.53], [1.52, 2.92], [2.9, 5.5]], { missing: [...NO_SHIFT.missing, 'chip size'] }),
  row('Barco', 'I600-4K15', 'https://assets.barco.com/m/710289a2abf9ce1c/original/I600-4K15-en-Spec-sheet.pdf', { ...UHD_TALL, lumens: 14000, chip: chip(0.8, 16, 10), ...NO_SHIFT.shift, ...size(522, 198, 494), weight: 23.7, power: 1200 }, [[0.37, 0.37], [0.5, 0.5], [0.65, 0.8], [0.8, 1], [1, 1.4], [1.4, 2.1], [2.1, 4], [4, 7.4]], { missing: [...NO_SHIFT.missing, 'the most power it takes: 1200 W is typical'], measured: 'ISO' }),
  row('Barco', 'UDM-4K30', 'https://www.barco.com/en/product/udm-4k30', { ...UHD_TALL, lumens: 25000, chip: chip(0.9, 16, 10), ...NO_SHIFT.shift, ...size(540, 339, 725), weight: 48, power: 2300 }, TLD, { missing: NO_SHIFT.missing }),
  row('Barco', 'UDX-4K40 FLEX', 'https://assets.barco.com/m/5860ce9046d5b527/original/UDX-4K40-FLEX-en-Spec-sheet.pdf', { ...UHD_TALL, lumens: 35500, chip: chip(0.9, 16, 10), ...NO_SHIFT.shift, ...size(660, 350, 830), weight: 92, power: 3750 }, TLD, { missing: NO_SHIFT.missing }),
  row('BenQ', 'LK954ST', 'https://www.benq.eu/en-eu/business/projector/lk954st/specifications.html', { ...UHD, lumens: 5100, fstop: 1.83, ...shift(0.6, 0.23), ...size(416, 166, 351), weight: 7, power: 440 }, [[0.81, 0.89]], { missing: ['chip size', 'the most power it takes: 440 W is typical'] }),
  row('BenQ', 'LU935ST', 'https://www.benq.eu/en-eu/business/projector/lu935st/specifications.html', { ...WUXGA, lumens: 5500, fstop: 1.83, ...shift(0.6, 0.23), ...size(416, 166, 351), weight: 7, power: 440 }, [[0.81, 0.89]], { missing: ['chip size', 'the most power it takes: 440 W is typical'] }),
  row('Christie', 'DWU23-HS', 'https://www.christiedigital.com/globalassets/resources/public/christie-dwu19-hs-dwu23-hs-datasheet.pdf', { ...WUXGA, lumens: 21000, chip: chip(0.96, 16, 10), ...NO_SHIFT.shift, ...size(596, 203, 677), weight: 41.6, power: 1604 }, [[0.38, 0.38], [0.65, 0.75], [0.84, 1.02], [1.02, 1.36], [1.2, 1.5], [1.5, 2], [2, 4], [4, 7], [7.2, 10.8]], { missing: NO_SHIFT.missing }),
  row('Christie', 'Griffyn 4K35-RGB', 'https://www.christiedigital.com/products/projectors/all-projectors/griffyn-series/griffyn-4k35-rgb/', { pxW: 4096, pxH: 2160, lumens: 32500, chip: chip(1.38, 4096, 2160), ...NO_SHIFT.shift, ...size(635, 380, 922), weight: 81.2, power: 2800 }, [[0.38, 0.38], [0.72, 0.72], [0.9, 0.9], [1.13, 1.66], [1.45, 2.17], [1.95, 3.26], [2.71, 3.89], [3.89, 5.43], [4.98, 7.69]], { missing: NO_SHIFT.missing }),
  row('Christie', 'M 4K25 RGB', 'https://www.christiedigital.com/globalassets/resources/public/M-4K25-RGB-datasheet.pdf', { ...UHD, lumens: 22500, chip: chip(0.95, 16, 9), ...NO_SHIFT.shift, ...size(525, 270, 617), weight: 41.7, power: 1800 }, [[0.37, 0.37], [0.67, 0.67], [0.8, 1.16], [1.1, 1.1], [1.16, 1.49], [1.4, 1.8], [1.8, 2.6], [2.6, 4.1], [4.1, 6.9], [6.9, 10.4]], { missing: NO_SHIFT.missing }),
  row('Digital Projection', 'TITAN Laser 37000 WU', 'https://www.digitalprojection.com/en/projectors/titan-laser-wuxga-4k-uhd/', { ...WUXGA, lumens: 37000, ...NO_SHIFT.shift, ...size(650, 397.3, 969.3), weight: 95, power: 0 }, [[0.37, 0.37], [0.65, 0.85], [0.67, 0.67], [0.8, 1.16], [1.12, 1.12], [1.16, 1.49], [1.39, 1.87], [1.87, 2.56], [2.56, 4.16], [4.16, 6.96], [6.92, 10.36]], { missing: [...NO_SHIFT.missing, 'power', 'chip size'], measured: 'the maker does not say how' }),
  row('Epson', 'EB-PU1008B', EPSON_2010, { ...WUXGA, lumens: 8500, chip: chip(0.76, 16, 10), ...shift(0.67, 0.3), ...size(545, 164, 436), weight: 16.3, power: 535 }, [[1.44, 2.32]], { measured: 'the maker does not say how' }),
  row('Epson', 'EB-PU2010B', EPSON_2010, { ...WUXGA, lumens: 10000, chip: chip(1, 16, 10), ...shift(0.6, 0.18), ...size(545, 164, 436), weight: 16.8, power: 535 }, [[1.57, 2.56]], { measured: 'the maker does not say how' }),
  row('Epson', 'EB-PU2220B', 'https://files.support.epson.com/pdf/specs/specifications_ebpu2220series_en_r103.pdf', { ...WUXGA, lumens: 20000, chip: chip(1, 16, 10), ...shift(0.6, 0.18), ...size(586, 185, 492), weight: 24.4, power: 1301 }, [[0.35, 0.35], [0.48, 0.57], [0.64, 0.77], [0.77, 1.07], [0.86, 1.21], [1.06, 1.69], [1.19, 1.62], [1.57, 2.56], [2.42, 3.71], [3.54, 5.41], [5.27, 7.41]], { measured: 'the maker does not say how' }),
  row('Optoma', 'ZK810T', 'https://www.optomausa.com/product/proscene-zk810t', { ...UHD, lumens: 8500, ...shift(0.55, 0.25), ...size(486, 185, 433), weight: 15, power: 530 }, [[1.26, 2]], { missing: ['chip size'], measured: 'the maker does not say how' }),
  row('Optoma', 'ZU820TST', 'https://www.optomausa.com/product/proscene-zu820tst', { ...WUXGA, lumens: 8200, ...shift(0.5, 0.15), ...size(486, 185, 394), weight: 12.6, power: 520 }, [[0.75, 0.95]], { missing: ['chip size'], measured: 'the maker does not say how' }),
  row('Panasonic', 'PT-MZ20KL', PANASONIC + 'download/catalog/pdf/PT_MZ20K_S_2P_ctlg_Eng.pdf', { ...WUXGA, lumens: 20000, chip: chip(1, 16, 10), ...shift(0.6, 0.2), ...size(650, 185, 440), weight: 23, power: 1100 }, [[0.33, 0.353], [0.48, 0.55], [0.55, 0.69], [0.69, 0.95], [0.95, 1.36], [1.35, 2.1], [2.1, 4.14], [4.14, 7.4]]),
  row('Panasonic', 'PT-REQ15', PANASONIC + 'products/req15/spec/', { ...UHD_TALL, lumens: 15000, chip: chip(0.8, 16, 10), ...shift(0.6, 0.29), ...size(498, 212, 648), weight: 28.7, power: 1140 }, [[1.36, 2.1]]),
  row('Panasonic', 'PT-RQ25K', PANASONIC + 'products/rq25k/spec/', { ...UHD_TALL, lumens: 20000, chip: chip(0.8, 16, 10), ...shift(0.66, 0.24), ...size(550, 220, 570), weight: 35, power: 1490 }, RQ25),
  row('Panasonic', 'PT-RZ24K', PANASONIC + 'download/catalog/pdf/Lineup-G60.pdf', { ...WUXGA, lumens: 20000, chip: chip(0.8, 16, 10), ...shift(0.66, 0.24), ...size(550, 220, 570), weight: 35, power: 1470 }, RQ25),
  row('Panasonic', 'PT-RQ35K2', PANASONIC + 'products/rq35k/spec/', { ...UHD_TALL, lumens: 30500, chip: chip(0.96, 16, 10), ...shift(0.55, 0.2), ...size(598, 353, 780), weight: 69.8, power: 2550 }, RQ35),
  row('Panasonic', 'PT-RZ34K2', PANASONIC + 'download/catalog/pdf/Lineup-G60.pdf', { ...WUXGA, lumens: 30500, chip: chip(0.96, 16, 10), ...shift(0.55, 0.2), ...size(598, 353, 780), weight: 68.6, power: 2450 }, RQ35),
  row('Sony', 'VPL-FHZ91L', 'https://pro.sony/ue_US/pdf/vpl-fhz91l', { ...WUXGA, lumens: 9000, chip: chip(1, 16, 10), ...shift(0.5, 0.24), ...size(544, 205, 564), weight: 26, power: 840 }, [[0.75, 0.94]], { missing: ['its other lenses: these figures are for the VPLL-Z4107'], measured: 'the maker does not say how' }),
  row('Sony', 'VPL-FHZ131L', 'https://pro.sony/ue_US/pdf/vpl-fhz131l', { ...WUXGA, lumens: 13000, chip: chip(1, 16, 10), ...shift(0.5, 0.24), ...size(544, 205, 564), weight: 27, power: 1076 }, [[0.75, 0.94]], { missing: ['its other lenses: these figures are for the VPLL-Z4107'], measured: 'the maker does not say how' }),
];

/** The lens of a model that suits a throw ratio best: one that reaches it, else the nearest. */
export function lensFor(model, ratio) {
  const off = ([low, high]) => Math.max(low - ratio, ratio - high, 0);
  return model.lenses.reduce((best, l, i) => (off(l) < off(model.lenses[best]) - 1e-9 ? i : best), 0);
}
/** A projector of the plan with the figures of a model and one of its lenses. */
export function asModel(o, model, lens = lensFor(model, o.throw)) {
  const [low, high] = model.lenses[lens], hold = (v, a, b) => Math.min(b, Math.max(-a, v)), f = model.figures;
  return {
    ...o, ...f, lens: 'custom', offset: 0, throwMin: low, throwMax: high, throw: Math.min(high, Math.max(low, o.throw)),
    shiftV: hold(o.shiftV, f.shiftDown, f.shiftUp), shiftH: hold(o.shiftH, f.shiftLeft, f.shiftRight),
  };
}
