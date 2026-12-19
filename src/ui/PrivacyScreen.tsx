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
          <li>If you agree to health data: body weight, measurements, food log, targets and body-composition reports.</li>
          <li>Progress photos, only if you take them. They sit in a private folder only you can open, and are never sent to any AI.</li>
          <li>If you turn on reminders: their times, your time zone, and the address your phone's push service (Apple, Google or Mozilla) gives us. Reminders never contain your numbers.</li>
          <li>Problem reports you send, with the page, app version and phone type.</li>
          <li>Which consents you gave and when, so we can show what you agreed to.</li>
          <li>How many AI requests you made and their size in tokens, to keep within fair-use limits. Never the text or photos themselves.</li>
        </ul>
        <h2>What goes to Google (Gemini)</h2>
        <p>Only if you turned on AI reading, and only when you use an AI feature: the meal text you type, the photo you choose, or the file you import. Our server sends it on your behalf, so your email is never included.</p>
        <p><strong>We use Google's free service.</strong> Google may use what is sent to improve its products, and people at Google may read it. So don't send anything private: leave out names, faces, ID numbers and medical details. The photo tool has a cover box for hiding things. Body-composition reports and progress photos are never sent to Google.</p>
        <p>The app may switch to Anthropic's Claude for this instead. If it does, the same content goes to Anthropic, not Google.</p>
        <h2>Who can see it</h2>
        <p>Only you. Every table is locked to its owner in the database. The app owner can see that your account exists but does not read your logs.</p>
        <h2>Your rights</h2>
        <ul>
          <li><strong>See and download it:</strong> Settings → Your data → Download my data.</li>
          <li><strong>Change your mind:</strong> Settings → Privacy. Turning a consent off stops new use straight away.</li>
          <li><strong>Delete it:</strong> Settings → Your data → Delete my account removes your account and every row and photo, immediately.</li>
        </ul>
        <p className="muted">TwentyKilo is a private, invite-only app for adults (18+). It gives general fitness guidance, not medical advice.</p>
      </section>
    </>
  )
}
