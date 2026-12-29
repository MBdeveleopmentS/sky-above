// Name, version and icon inside the program file. node brand.js <exe> <ico> <version> <folder with node_modules>
const fs = require('fs'), path = require('path'), { pathToFileURL } = require('url'), [, , exe, ico, v, mods] = process.argv;
(async () => {
  const R = await import(pathToFileURL(path.join(mods, 'node_modules/resedit/dist/index.js')).href), x = R.NtExecutable.from(fs.readFileSync(exe)), r = R.NtExecutableResource.from(x), icons = R.Resource.IconGroupEntry.fromEntries(r.entries), f = R.Data.IconFile.from(fs.readFileSync(ico));
  for (const g of icons) R.Resource.IconGroupEntry.replaceIconsForResource(r.entries, g.id, g.lang, f.icons.map(i => i.data));
  const vi = R.Resource.VersionInfo.fromEntries(r.entries)[0], n = v.split('.').map(Number), l = vi.getAllLanguagesForStringValues()[0]; vi.setFileVersion(n[0], n[1], n[2], 0, l.lang); vi.setProductVersion(n[0], n[1], n[2], 0, l.lang);
  vi.setStringValues(l, { ProductName: 'Sky Above', FileDescription: 'Sky Above', CompanyName: 'Sky Above', LegalCopyright: 'GPL-3.0', OriginalFilename: 'Sky Above.exe', InternalName: 'Sky Above' }); vi.outputToResourceEntries(r.entries); r.outputResource(x); fs.writeFileSync(exe, Buffer.from(x.generate()));
})().catch(e => { console.error(e); process.exit(1); });
