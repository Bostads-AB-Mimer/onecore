/** A plain local page for reading a report before the web app exists. */

const TOPIC_LABEL = {
  intent: 'Avsikten',
  process: 'Processer och regler',
  architecture: 'Förmågor och tjänster',
  'data-access': 'Data och behörigheter',
  'hard-to-revert': 'Svårt att backa',
  ux: 'Användarupplevelsen',
}
const CHANGE_LABEL = { added: 'Ny', modified: 'Ändrad', removed: 'Borttagen' }
const ASPECT_LABEL = { docs: 'dokumentation', handler: 'kod' }
const NOT_COVERED_LABEL = {
  'process-without-docs':
    'Processkod ändrades men ingen processbeskrivning (DOCS_*.md)',
  'undocumented-endpoint': 'Ny endpoint saknar Swagger-dokumentation',
  'ui-without-images': 'Gränssnittet ändrades men bilder saknas',
}

const escape = (value) =>
  String(value).replace(
    /[&<>"']/g,
    (c) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[
        c
      ]
  )

const list = (items) => `<ul>${items.map((i) => `<li>${i}</li>`).join('')}</ul>`
const section = (title, items) =>
  items.length === 0
    ? ''
    : `<details><summary>${escape(title)} (${items.length})</summary>${list(items)}</details>`

const fieldText = ({ added, removed, modified }) =>
  [
    added.length > 0 && `nya: ${added.join(', ')}`,
    removed.length > 0 && `borttagna: ${removed.join(', ')}`,
    modified.length > 0 && `ändrade: ${modified.join(', ')}`,
  ]
    .filter(Boolean)
    .join('; ')

export function renderPreview(report) {
  const { interpretation, pr, head } = report
  const repo = pr?.url.replace(/\/pull\/\d+$/, '')
  const link = ({ path, line }) => {
    const label = `${escape(path.split('/').at(-1))}${line ? `:${line}` : ''}`
    const url = `${repo}/blob/${head}/${path.split('/').map(encodeURIComponent).join('/')}${line ? `#L${line}` : ''}`
    return repo
      ? `<a href="${escape(url)}">${label}</a>`
      : `<span title="${escape(path)}">${label}</span>`
  }
  const image = (file, label) =>
    file ? `<div>${label}<img src="${escape(file)}" alt="${label}"></div>` : ''

  return `<!doctype html>
<html lang="sv"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<title>${escape(pr ? `#${pr.number}` : head.slice(0, 10))} – visuell granskning</title>
<style>
body{font:16px/1.5 system-ui,sans-serif;max-width:46rem;margin:2rem auto;padding:0 1rem;color:#1d1d1b;background:#fff}
h1{font-size:1.25rem;line-height:1.4;margin:.25rem 0 1.5rem}
article{border-left:3px solid #2374d6;padding:.1rem 0 .1rem 1rem;margin:0 0 1.25rem}
article h2{font-size:1rem;margin:0}article p{margin:.25rem 0}
small,.meta{color:#5c5c58;font-size:.85rem}
details{border-top:1px solid #ddd;padding:.5rem 0}summary{cursor:pointer}
li{overflow-wrap:anywhere}pre{overflow:auto;background:#f4f4f2;padding:.75rem}
.pair{display:grid;grid-template-columns:1fr 1fr;gap:1rem}img{max-width:100%;border:1px solid #ddd}
</style></head><body>
<div class="meta">${pr ? `<a href="${escape(pr.url)}">#${pr.number}</a> · ${escape(pr.author)} · ` : ''}commit ${escape(head.slice(0, 10))} · ${interpretation.visibleWords} ord${interpretation.ticketRead ? '' : ' · Linear-kortet är inte läst'}</div>
<h1>${escape(interpretation.summary)}</h1>
${interpretation.decisions
  .map(
    (d) => `<article><h2>${TOPIC_LABEL[d.topic]}: ${escape(d.question)}</h2>
<p>${escape(d.context)}</p>
<small>${d.basis === 'code' ? 'Utläst ur koden' : 'Tolkning'}${d.refs.length > 0 ? ` · ${d.refs.map(link).join(' · ')}` : ''}</small></article>`
  )
  .join('\n')}
${report.images
  .map(
    (i) =>
      `<figure><div class="pair">${image(i.before, 'Före')}${image(i.after, 'Efter')}</div><figcaption>${escape(i.caption)} <small>Påhittad data</small></figcaption></figure>`
  )
  .join('')}
${section(
  'Kunde inte visas',
  report.notCovered.map(
    (n) =>
      `${NOT_COVERED_LABEL[n.code]}: ${n.paths.map((path) => link({ path })).join(', ')}`
  )
)}
${section(
  'Övervägt men inte med som fråga',
  interpretation.notAsked.map(
    (n) => `${TOPIC_LABEL[n.topic]}: ${escape(n.why)}`
  )
)}
${section('Berörda förmågor', report.capabilities.map(escape))}
${section(
  'Berörda delar',
  report.packages.map(
    (p) => `${escape(p.name)}, ${p.files} filer${p.isNew ? ' (ny)' : ''}`
  )
)}
${section(
  'Nya beroenden',
  report.dependencies.map((d) => escape(`${d.from} använder ${d.to}`))
)}
${section(
  'Endpoints (kod som de anropar i andra filer jämförs inte)',
  report.endpoints.map(
    (e) =>
      `${CHANGE_LABEL[e.change]} i ${escape(e.package)}: <code>${escape(`${e.method} ${e.path}`)}</code>${e.aspects ? ` (${e.aspects.map((a) => ASPECT_LABEL[a]).join(' och ')})` : ''}${e.callers.length > 0 ? `, sökvägen finns i ${e.callers.map((path) => link({ path })).join(', ')}` : ''}`
  )
)}
${section(
  'Delade typer',
  report.types.map(
    (t) =>
      `${CHANGE_LABEL[t.change]}: <code>${escape(t.name)}</code> ${escape(t.fields ? fieldText(t.fields) : '')}`
  )
)}
${report.processes
  .flatMap((p) =>
    p.diagrams.map(
      (d) =>
        `<details><summary>Process: ${escape(p.path.split('/').at(-1))}</summary><div class="pair"><div>Före<pre>${escape(d.before ?? '–')}</pre></div><div>Efter<pre>${escape(d.after ?? '–')}</pre></div></div></details>`
    )
  )
  .join('')}
</body></html>
`
}
