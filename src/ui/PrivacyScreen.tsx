import { Icon } from './kit'

// Plain-English privacy notice, reachable before consent and from Settings
export function PrivacyScreen({ onBack }: { onBack: () => void }) {
  return (
    <>
      <header className="page-head">
        <button className="icon-btn" onClick={onBack} aria-label="Back"><Icon name="back" /></button>
        <h1 className="title-lg grow">Privacy</h1>
      </header>
      <section className="card prose">
        <h2>What we store</h2>
        <ul>
          <li>Your email and password (the password is stored hashed by Supabase, our database provider).</li>
          <li>Your date of birth, sex, height, training experience and goal, to calculate targets.</li>
          <li>Your programs and workouts.</li>
          <li>If you agree to health data: body weight, measurements, food log, targets and later steps and body-composition reports.</li>
          <li>Which consents you gave and when, so we can show what you agreed to.</li>
          <li>How many AI requests you made and their size in tokens, to keep within fair-use limits. Never the text or photos themselves.</li>
        </ul>
        <h2>What goes to Claude (Anthropic)</h2>
        <p>Only if you turned on AI reading, and only when you tap an AI button: the meal text you type, the photo you choose, or the file you import. Anthropic reads it and returns what it found; it is not used to train their models. Our server sends it on your behalf, so your email is never included.</p>
        <p>Cover names and ID numbers on reports before sending: the photo tool has a cover box for that.</p>
        <h2>Who can see it</h2>
        <p>Only you. Every table is locked to its owner in the database. The app owner can see that your account exists but does not read your logs.</p>
        <h2>Your rights</h2>
        <ul>
          <li><strong>See and download it:</strong> Settings → Your data → Download my data.</li>
          <li><strong>Change your mind:</strong> Settings → Privacy. Turning a consent off stops new use straight away.</li>
          <li><strong>Delete it:</strong> Settings → Your data → Delete my account removes your account and every row of your data, immediately.</li>
        </ul>
        <p className="muted">TwentyKilo is a private, invite-only app for adults (18+). It gives general fitness guidance, not medical advice.</p>
      </section>
    </>
  )
}
