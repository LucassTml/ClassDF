import { suite, sleep, fixture, path, fs } from './util.mjs'
suite('convert', async (a, step) => {
  await a.open(fixture('report.pdf')); const save = async (tool, name, fill) => { const f = path.join(a.tmp, name); await a.queue('save', f); await a.tool(tool); await fill?.(); await a.submit(); await a.toast(`Saved ${name}`); a.ok(fs.statSync(f).size > 200, name); return f }
  let word; await step('to Word, Excel, PowerPoint', async () => { word = await save('pdf to word', 'r.docx'); await save('pdf to excel', 'r.xlsx'); await save('pdf to powerpoint', 'r.pptx') })
  await step('to HTML, Markdown, text', async () => { await save('pdf to web', 'r.html'); await save('pdf to markdown', 'r.md'); a.ok(/Dana/.test(fs.readFileSync(await save('plain text', 'r.txt'), 'utf8'))) })
  await step('Word back to PDF through LibreOffice', async () => { await a.open(word); a.ok(/Dana Whitfield/.test(await a.plain(0))); await sleep(300); await a.shot('convert-word') })
})
