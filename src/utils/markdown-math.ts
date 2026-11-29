import { mathjax } from 'mathjax-full/js/mathjax.js'
import { TeX } from 'mathjax-full/js/input/tex.js'
import { SVG } from 'mathjax-full/js/output/svg.js'
import { LiteElement } from 'mathjax-full/js/adaptors/lite/Element.js'
import { liteAdaptor } from 'mathjax-full/js/adaptors/liteAdaptor.js'
import { RegisterHTMLHandler } from 'mathjax-full/js/handlers/html.js'
import 'mathjax-full/js/input/tex/ams/AmsConfiguration.js'

const adaptor = liteAdaptor()
RegisterHTMLHandler(adaptor)
const mathDocument = mathjax.document('', {
  InputJax: new TeX({
    packages: ['base', 'ams'],
    formatError: (_jax: unknown, error: Error) => { throw error },
  }),
  OutputJax: new SVG({ fontCache: 'local' }),
})

export function renderFormula(source: string, display: boolean) {
  const svg = adaptor.firstChild(mathDocument.convert(source, { display })) as LiteElement | null
  if (!svg) throw new Error('无法生成公式图像。')
  // MathJax reports dimensions in ex units. Use a consistent text scale in Word and the browser.
  const width = Math.ceil(parseFloat(adaptor.getAttribute(svg, 'width')) * 8)
  const height = Math.ceil(parseFloat(adaptor.getAttribute(svg, 'height')) * 8)
  adaptor.setAttribute(svg, 'width', String(width))
  adaptor.setAttribute(svg, 'height', String(height))
  return adaptor.outerHTML(svg)
}
