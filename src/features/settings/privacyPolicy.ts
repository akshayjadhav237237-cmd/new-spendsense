/**
 * The privacy policy shown in Settings. It is bundled so it works offline.
 * Keep it in step with PRIVACY.md and the web page: same facts, same date.
 */

export interface PrivacyPolicySection {
  heading: string;
  paragraphs: string[];
}

export interface PrivacyPolicy {
  title: string;
  updated: string;
  summary: string;
  sections: PrivacyPolicySection[];
}

export const PRIVACY_CONTACT_URL = 'https://github.com/akshayjadhav237237-cmd/new-spendsense/issues';

export const PRIVACY_POLICY: PrivacyPolicy = {
  title: 'Privacy policy',
  updated: '22 December 2026',
  summary:
    'Sovane is an expense tracker and a notebook for money you lend and borrow. It has no internet permission, no account, no ads and no analytics. What you add stays on your phone unless you choose to share it.',
  sections: [
    {
      heading: 'What we collect',
      paragraphs: [
        'Nothing. The developer never receives your data, so there is nothing for us to share or sell.',
        "Sovane doesn't have Android's internet permission, so the app itself can't send anything over the network.",
      ],
    },
    {
      heading: 'What is stored on your phone',
      paragraphs: [
        "Your expenses, budgets, goals, wallets, loans, the names and phone numbers you add to them, receipts and settings are kept in the app's private storage. Other apps can't read it.",
        "This data is left out of Android's cloud backup.",
      ],
    },
    {
      heading: 'Bank SMS (optional)',
      paragraphs: [
        'If you allow SMS access, Sovane reads messages on your phone to find bank and UPI payments. It also checks new messages as they arrive, even when the app is closed.',
        'It ignores messages from personal numbers. From a payment message it keeps details such as the amount, the merchant or sender, the date and the last digits of the account. The text of the message is not stored.',
        'You check each payment before it is added. Adding them automatically is off unless you turn it on.',
        'You can take SMS access away at any time in Android settings. The rest of the app keeps working.',
      ],
    },
    {
      heading: 'Camera and photos (optional)',
      paragraphs: [
        "Used when you add a receipt. The text on it is read on your phone. The picture stays in the app's private storage unless you share or export it.",
      ],
    },
    {
      heading: 'Microphone (optional)',
      paragraphs: [
        "Used only when you add an expense by voice. Your phone's own speech service, usually Google's, turns speech into text. It may send the audio to its servers, under that provider's privacy policy. When your phone is offline, an offline speech pack does this on the phone, if you have one installed.",
        "Sovane only gets the text. It doesn't save audio.",
      ],
    },
    {
      heading: 'Contacts',
      paragraphs: [
        "When you pick a contact, Android's own contact picker opens and Sovane gets only the one you choose. It can't read your contact list.",
      ],
    },
    {
      heading: 'Notifications (optional)',
      paragraphs: [
        'Used for budget alerts, bills that are due, loan reminders and quick add. They are created on your phone.',
      ],
    },
    {
      heading: 'When data leaves the app',
      paragraphs: [
        'Only when you send it: for example when you save or share a backup, export a statement, or send a reminder through your SMS app or WhatsApp. You review and send those messages yourself.',
        'Backups and exports are ordinary files that you control. They are not encrypted, so keep them somewhere safe.',
      ],
    },
    {
      heading: 'Deleting your data',
      paragraphs: [
        'Go to Settings, open Advanced and tap Erase all data. Uninstalling Sovane also removes everything in the app.',
        'Backups and exports you saved outside the app stay until you delete them.',
      ],
    },
    {
      heading: 'Children',
      paragraphs: ['Sovane is not directed at anyone under 18.'],
    },
    {
      heading: 'Changes and contact',
      paragraphs: [
        'If this policy changes, the new version comes with an app update and a new date at the top.',
        `Questions? Open an issue at ${PRIVACY_CONTACT_URL}`,
      ],
    },
  ],
};
