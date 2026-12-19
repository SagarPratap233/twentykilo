// What each reminder says, and which addresses we may send to. Pure, so it is tested from src/.
export const MESSAGES: Record<string, { title: string; body: string }> = {
  meal: { title: 'Log today’s meals', body: 'Two minutes now keeps your targets accurate.' },
  weigh_in: { title: 'Time to weigh in', body: 'After waking, before food. One tap on Today.' },
  measurements: { title: 'Weekly measurements', body: 'Tape measure out: two minutes on Today.' },
}

// A subscription's address comes from the user's phone. Only real push services are ever contacted.
const HOSTS = [/^fcm\.googleapis\.com$/, /^android\.googleapis\.com$/, /\.push\.apple\.com$/, /\.push\.services\.mozilla\.com$/, /\.notify\.windows\.com$/]
export function allowedEndpoint(endpoint: string): boolean {
  try {
    const url = new URL(endpoint)
    return url.protocol === 'https:' && url.port === '' && HOSTS.some((h) => h.test(url.hostname))
  } catch {
    return false
  }
}
