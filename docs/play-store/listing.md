# Store listing

Paste into Play Console → Grow users → Store presence → Main store listing. English (India) is the default language. Add Hindi (hi-IN) and Marathi (mr-IN) under Manage translations.

The limits are 30 characters for the title, 80 for the short description and 4,000 for the full description ([Google's listing guide](https://support.google.com/googleplay/android-developer/answer/9859152), [metadata policy](https://support.google.com/googleplay/android-developer/answer/9898842)). `npx tsx scripts/play-store/check-docs.ts` counts every block below and fails if one is too long.

**Why this title.** "Loan" in the title can make reviewers and users think the app lends money, which would bring in the personal loan rules. "Expenses & Splits" says what the app does without that risk. The brand name comes first so people can search for it.

The app's screens are in English. The Hindi and Marathi listings say so, so nobody installs it expecting a translated app.

## English (India) – en-IN

### Title

```title
Sovane: Expenses & Splits
```

### Short description

```short
Turn bank and UPI SMS into expenses. No account, no ads, no internet permission.
```

### Full description

```full
Sovane turns the SMS alerts your bank and UPI apps already send into a clear record of your spending. The reading happens on your phone, and the app has no internet permission.

Bank and UPI SMS
When a payment alert arrives, Sovane picks out the amount, the shop, the date, the last digits of the account and the reference number. You check it and approve it as an expense.
- New alerts are picked up as they arrive, even when the app is closed
- Messages from personal phone numbers, OTPs and offers are ignored
- The text of your messages is not stored
- Auto-add is off until you turn it on, and it only adds payments to shops
- Sent money to a friend? Save it as a loan instead of an expense
- Prefer not to give SMS access? Paste a bank message into the app instead

Banks word their messages differently, so some may need a quick correction or be missed. You can edit any entry.

Money lent to friends
- Note who you lent to or borrowed from, and record part payments
- Split a bill equally, by amount, by percentage or by share
- Send a reminder: Sovane writes the message and opens WhatsApp or your SMS app, and you press send
- Share a statement as a PDF or an image when someone asks what they owe

See where it went
- Spending by category and by month
- Monthly and category budgets, savings goals, recurring expenses and subscription dates
- Ask simple questions such as "how much did I spend on food this month?"

Other ways to add an expense
- Type it in, or scan a paper receipt
- Say it in English, Hindi or Hinglish
- Use the home screen widget or the quick-add notification

Privacy
- No account, no ads and no analytics
- Your records are kept in the app's private storage on your phone
- Hide amounts on screen, or block screenshots
- Save a backup file when you want one and restore it on another phone
- Erase everything from Settings, under Advanced

Voice entry uses your phone's own speech service, often Google's, which may send the audio to its servers. Sovane receives only the text. You can always type instead.

Permissions
SMS, microphone, camera and notifications are optional. You can turn down any of them and still add expenses by hand.

Sovane is a personal record book. It does not lend money, arrange loans, move money or connect to your bank account. The app's screens are in English.

The privacy policy and a way to contact us are linked on this page.
```

## Hindi – hi-IN

### Title

```title
Sovane: खर्च और बिल का हिसाब
```

### Short description

```short
बैंक और UPI के SMS से खर्च का हिसाब। न अकाउंट, न विज्ञापन, न इंटरनेट की अनुमति।
```

### Full description

```full
पेमेंट होते ही बैंक या UPI ऐप का SMS आता है। Sovane उसी SMS से आपके खर्च का हिसाब बना देता है। मैसेज आपके फ़ोन पर ही पढ़े जाते हैं, और ऐप के पास इंटरनेट की अनुमति नहीं है।

बैंक और UPI के SMS
पेमेंट का मैसेज आने पर Sovane उसमें से रकम, दुकान का नाम, तारीख, खाते के आख़िरी अंक और रेफ़रेंस नंबर निकालता है। आप देखकर मंज़ूर करते हैं, तब वह खर्च में जुड़ता है।
- ऐप बंद हो, तब भी नए मैसेज आते ही जाँचे जाते हैं
- निजी नंबरों से आए मैसेज, OTP और ऑफ़र छोड़ दिए जाते हैं
- मैसेज का पूरा टेक्स्ट सेव नहीं होता
- खर्च अपने आप जुड़ने की सुविधा (Auto-add) तभी चालू होती है जब आप उसे चालू करें, और यह सिर्फ़ दुकानों के पेमेंट जोड़ती है
- दोस्त को पैसे भेजे? उसे खर्च की जगह उधार में दर्ज करें
- SMS की अनुमति नहीं देना चाहते? बैंक का मैसेज कॉपी करके ऐप में पेस्ट कर दें

हर बैंक के मैसेज की भाषा अलग होती है। इसलिए कभी-कभी कोई एंट्री सुधारनी पड़ सकती है या कोई मैसेज छूट सकता है।

दोस्तों को दिए पैसे
- किसे कितने पैसे दिए या किससे लिए, लिखकर रखें
- थोड़ा-थोड़ा करके लौटाए गए पैसे भी दर्ज करें
- बिल बराबर बाँटें, या रकम, प्रतिशत या हिस्से के हिसाब से
- याद दिलाने के लिए Sovane मैसेज लिखकर WhatsApp या SMS ऐप खोल देता है। भेजना आपके हाथ में है
- कोई पूछे कि कितना बाकी है, तो PDF या फ़ोटो में पूरा हिसाब भेज दें

पैसा कहाँ गया
- कैटेगरी और महीने के हिसाब से खर्च
- महीने का बजट, हर कैटेगरी का बजट, बचत के लक्ष्य और सब्सक्रिप्शन की तारीखें

खर्च जोड़ने के और तरीके
- हाथ से लिखें या रसीद स्कैन करें
- हिंदी, अंग्रेज़ी या हिंग्लिश में बोलें
- होम स्क्रीन के विजेट या नोटिफ़िकेशन से जोड़ें

प्राइवेसी
- न अकाउंट बनाना है, न विज्ञापन हैं, न आपके इस्तेमाल पर नज़र रखी जाती है
- आपका हिसाब फ़ोन में ऐप की अपनी जगह पर रहता है
- स्क्रीन पर रकम छिपा सकते हैं
- जब चाहें बैकअप फ़ाइल बनाएँ और दूसरे फ़ोन पर वापस लाएँ
- Settings में Advanced के अंदर जाकर सब कुछ मिटा सकते हैं

बोलकर खर्च जोड़ने पर आपके फ़ोन की स्पीच सर्विस काम करती है, जो अक्सर Google की होती है। वह आवाज़ को अपने सर्वर पर भेज सकती है। Sovane को सिर्फ़ टेक्स्ट मिलता है। चाहें तो बोलने की जगह टाइप करें।

SMS, माइक, कैमरा और नोटिफ़िकेशन की अनुमति देना ज़रूरी नहीं है। इनके बिना भी आप हाथ से खर्च जोड़ सकते हैं।

Sovane सिर्फ़ आपका निजी हिसाब रखता है। यह लोन नहीं देता, लोन दिलवाता नहीं, पैसे ट्रांसफ़र नहीं करता और आपके बैंक खाते से नहीं जुड़ता।

ध्यान दें: ऐप की स्क्रीन अंग्रेज़ी में हैं।
```

## Marathi – mr-IN

### Title

```title
Sovane: खर्च आणि बिलाचा हिशोब
```

### Short description

```short
बँक आणि UPI च्या SMS मधून खर्चाची नोंद. अकाउंट, जाहिराती, इंटरनेट परवानगी नाही.
```

### Full description

```full
पैसे दिले की बँकेचा किंवा UPI ॲपचा SMS येतो. Sovane त्याच SMS मधून तुमच्या खर्चाची नोंद तयार करतं. मेसेज तुमच्या फोनवरच वाचले जातात आणि ॲपकडे इंटरनेटची परवानगी नाही.

बँक आणि UPI चे SMS
पेमेंटचा मेसेज आला की Sovane त्यातून रक्कम, दुकानाचं नाव, तारीख, खात्याचे शेवटचे अंक आणि रेफरन्स नंबर शोधतं. तुम्ही तपासून मंजूर केलं की खर्चाची नोंद होते.
- ॲप बंद असलं तरी नवे मेसेज आल्याबरोबर तपासले जातात
- खासगी नंबरवरून आलेले मेसेज, OTP आणि ऑफर्स वगळल्या जातात
- मेसेजचा पूर्ण मजकूर साठवला जात नाही
- खर्च आपोआप जोडण्याची सोय (Auto-add) तुम्ही सुरू केली तरच चालू होते, आणि ती फक्त दुकानांचे पेमेंट जोडते
- मित्राला पैसे पाठवले? ते खर्चाऐवजी उधारीत नोंदवा
- SMS ची परवानगी द्यायची नाही? बँकेचा मेसेज कॉपी करून ॲपमध्ये पेस्ट करा

प्रत्येक बँकेच्या मेसेजची भाषा वेगळी असते. त्यामुळे कधीतरी एखादी नोंद दुरुस्त करावी लागेल किंवा एखादा मेसेज सुटू शकतो.

मित्रांना दिलेले पैसे
- कोणाला किती पैसे दिले किंवा कोणाकडून घेतले, ते लिहून ठेवा
- थोडे थोडे करून परत मिळालेले पैसेही नोंदवा
- बिल समान वाटा, किंवा रक्कम, टक्के किंवा हिश्श्यानुसार वाटा
- आठवण करून देण्यासाठी Sovane मेसेज लिहून WhatsApp किंवा SMS ॲप उघडतं. पाठवायचं की नाही, ते तुम्ही ठरवता
- किती बाकी आहे असं कोणी विचारलं तर PDF किंवा फोटोमध्ये पूर्ण हिशोब पाठवा

पैसे कुठे गेले
- प्रकारानुसार आणि महिन्यानुसार खर्च
- महिन्याचं बजेट, प्रत्येक प्रकाराचं बजेट, बचतीची उद्दिष्टं आणि सबस्क्रिप्शनच्या तारखा

खर्च नोंदवण्याचे इतर मार्ग
- हाताने लिहा किंवा पावती स्कॅन करा
- इंग्रजी, हिंदी किंवा हिंग्लिशमध्ये बोला
- होम स्क्रीनवरच्या विजेटमधून किंवा नोटिफिकेशनमधून नोंद करा

गोपनीयता
- अकाउंट लागत नाही, जाहिराती नाहीत आणि तुमच्या वापरावर नजर ठेवली जात नाही
- तुमच्या नोंदी फोनमध्ये ॲपच्या स्वतःच्या जागेत राहतात
- स्क्रीनवरच्या रकमा लपवता येतात
- हवा तेव्हा बॅकअप फाइल तयार करा आणि दुसऱ्या फोनवर परत आणा
- Settings मधल्या Advanced मध्ये जाऊन सगळं पुसून टाकता येतं

बोलून खर्च नोंदवताना तुमच्या फोनची स्पीच सर्व्हिस वापरली जाते, जी बहुतेक वेळा Google ची असते. ती आवाज स्वतःच्या सर्व्हरवर पाठवू शकते. Sovane ला फक्त मजकूर मिळतो. बोलण्याऐवजी टाइपही करता येतं.

SMS, माइक, कॅमेरा आणि नोटिफिकेशनची परवानगी देणं बंधनकारक नाही. त्याशिवायही हाताने खर्च नोंदवता येतो.

Sovane ही फक्त तुमची खासगी हिशोबाची वही आहे. ती कर्ज देत नाही, कर्ज मिळवून देत नाही, पैसे पाठवत नाही आणि तुमच्या बँक खात्याशी जोडलेली नाही.

लक्षात घ्या: ॲपच्या स्क्रीन इंग्रजीत आहेत.
```

Ask a native Hindi speaker and a native Marathi speaker to read these once before publishing. They were written with care but not reviewed by a second person.

## Category and contact

- Category: **Finance**
- Tags (choose in Console from its own list): the closest matches to budgeting, expense tracking and personal finance
- Email: **you must enter a developer email in Console. Google shows it publicly.** Use an address made for the app, not your personal one. It is left out of this repository on purpose.
- Website: optional. Leave blank or use the privacy site address.
- Privacy policy URL: the address of the page you deploy from [privacy-site/](privacy-site/)

## Graphics

| Asset | File | Size |
|---|---|---|
| App icon | `icon-512.png` | 512 × 512 |
| Feature graphic | `feature-graphic.png` | 1024 × 500 |
| Phone screenshots | `screenshots/*.png`, in number order | 1080 × 1920 |

Make the graphics again from the final 2.14.0 build before you upload. Screenshots must show the app as it is ([metadata policy](https://support.google.com/googleplay/android-developer/answer/9898842)).

```bash
npm run build
npx tsx scripts/play-store/capture-store-screenshots.ts
npx tsx scripts/play-store/render-feature-graphic.ts
```

## Keep out of any later edit

- "best", "#1", "top", "free", prices or download counts
- Emojis, or capitals for emphasis
- Lists of keywords, or bank and brand names as if they endorse Sovane
- "Credit score". The in-app "pays back on time" score is a private note, not a credit report.
- "AI". The chat screen follows fixed rules.
- "Everything stays on your phone" without the voice note. The phone's speech service may go online.
- "Loan app", "get a loan", "lender"
