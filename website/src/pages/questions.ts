export interface Question {
  question: string;
  answer: string;
}

export const HOME_QUESTIONS: readonly Question[] = [
  { question: 'Does the AI make the final decision?', answer: 'No. It flags problems and shows the evidence. A person on your team approves every claim.' },
  { question: 'Which jobs can I manage?', answer: 'Solar PV jobs, and solar with a battery. Each job gets the evidence list for its type. If you install something else, tell us when you book a demo.' },
  { question: 'How do claims reach the REC Registry?', answer: 'You export the finished job with its evidence and lodge the claim in the REC Registry yourself, or your agent does. SolaraBridge doesn’t lodge claims for you.' },
  { question: 'Can an installer sign without the app?', answer: 'Installers sign in the app, so each declaration is tied to their own account. Customers don’t need the app: they sign on the installer’s phone, or from a link sent by email or SMS.' },
];

export const HELP_GROUPS: ReadonlyArray<{ title: string; id: string; items: readonly Question[] }> = [
  {
    title: 'Signing in',
    id: 'signing-in',
    items: [
      { question: 'I forgot my password', answer: 'Choose “Forgot password?” on the sign-in page and enter your work email. We’ll send a link that lets you set a new one.' },
      { question: 'The email hasn’t arrived', answer: 'Check your spam or junk folder and that you used your work email. For your security, we don’t say whether an address has an account. If nothing arrives, contact us.' },
      { question: 'I can’t get into my email', answer: 'Ask your account owner to update your email address in the team list, or contact us.' },
    ],
  },
  {
    title: 'Company accounts',
    id: 'company-accounts',
    items: [
      { question: 'How do I create a company account?', answer: 'Fill in the sign-up form with your ABN and your details, then open the link we email you and enter the password you chose. That turns on the account.' },
      { question: 'How do installers join?', answer: 'The company invites them. Each person gets a link or code, sets a password, and adds their accreditation and licences. Installers can’t sign up on this website.' },
      { question: 'What if my company name or ABN is already in use?', answer: 'Someone at your company may already have an account. Ask them to invite you, or contact us.' },
    ],
  },
  {
    title: 'Jobs and evidence',
    id: 'jobs-and-evidence',
    items: [
      { question: 'What does the app record with a photo?', answer: 'The time, the location and the distance from the job address. Photos are taken in the app, not chosen from the phone’s gallery.' },
      { question: 'Does the app work without reception?', answer: 'Yes. The installer can keep capturing. The app sends everything when the phone is back online.' },
      { question: 'What happens if something needs to be redone?', answer: 'Your reviewer returns the item with a reason, and the installer sees what to retake in the app.' },
      ...HOME_QUESTIONS.slice(2),
    ],
  },
];
