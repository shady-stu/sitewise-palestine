import { lines } from '../src/lines.js'

// Reads one streamed OpenAI response. Passes on the words of the answer as they
// come, and returns the whole response with its function calls.
export async function readResponse(response, onText) {
  let parts = []
  for await (const line of lines(response.body)) {
    if (line.startsWith('data:')) parts.push(line.slice(5).trimStart())
    if (line || !parts.length) continue
    const event = JSON.parse(parts.join('\n'))
    parts = []
    if (event.type === 'response.output_text.delta') onText(event.delta)
    else if (event.type === 'response.completed') return event.response
    else if (/^(response\.(failed|incomplete)|error)$/.test(event.type))
      throw Error('The model could not finish this answer. Please retry.')
  }
  throw Error('The answer was interrupted. Please retry.')
}
