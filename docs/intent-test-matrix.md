# Care Tally intent test matrix

The matrix covers 120 phrases, with four English, four Hindi, and four Telugu phrases per intent. Number formats include words, Western digits, and native-script digits. Some phrases use fillers or code-switching as they might at a hospital counter.

Run each phrase as a final transcript in the matching app language, then repeat with a live microphone where available. Start each row in a fresh stay and apply the setup listed for its section. Use fictional payments and receipts. A transcript that opens the wrong screen, loses a supplied field, or gives only part of the expected response fails the row.

## 1. Log a payment

Start with an empty ledger. Check the amount, counter or mode, and any supplied receipt reference in the draft and readback. Confirm any recognized draft using “Yes” or its language equivalent. A supplied reference should persist after confirmation.

| ID | Language | Transcript | Expected fields |
| --- | --- | --- | --- |
| P01 | EN | I paid five thousand at cash counter. | 5000, cash counter |
| P02 | EN | Cash counter, five thousand. | 5000, cash counter |
| P03 | EN | Five thousand cash. | 5000, cash |
| P04 | EN | Umm, receipt number 1234, paid 5000 by UPI. | 5000, UPI, 1234 |
| P05 | HI | नकद काउंटर को पाँच हज़ार दिए। | 5000, नकद काउंटर |
| P06 | HI | रसीद नंबर १२३४, ५००० रुपये नकद दिए। | 5000, नकद, 1234 |
| P07 | HI | असल में, यूपीआई से पाँच हज़ार दिए, रसीद 1234। | 5000, यूपीआई, 1234 |
| P08 | HI | काउंटर दो को ५००० दिए, रसीद नंबर १२३४। | 5000, काउंटर दो, 1234 |
| P09 | TE | నగదు కౌంటర్‌కు ఐదు వేలు చెల్లించాను. | 5000, నగదు కౌంటర్ |
| P10 | TE | రసీదు సంఖ్య ౧౨౩౪, ౫౦౦౦ నగదుగా ఇచ్చాను. | 5000, నగదు, 1234 |
| P11 | TE | అంటే, యూపీఐతో 5000 చెల్లించాను, రసీదు సంఖ్య 1234. | 5000, యూపీఐ, 1234 |
| P12 | TE | కౌంటర్ రెండుకు ౫౦౦౦ చెల్లించాను రసీదు సంఖ్య ౧౨౩౪. | 5000, కౌంటర్ రెండు, 1234 |

## 2. Ask for remaining balance

Set ₹5,00,000 insured and ₹2,00,000 claimed in the fresh stay. Expect the Cover & Schemes view and spoken remaining balance of ₹3,00,000, with the payout caveat.

| ID | Language | Transcript |
| --- | --- | --- |
| B01 | EN | What's left in my insurance? |
| B02 | EN | How much cover is remaining? |
| B03 | EN | Check cover. |
| B04 | EN | Umm, remaining cover, please. |
| B05 | HI | बीमा कितना बचा है? |
| B06 | HI | असल में, मेरे बीमे में कितना बाकी है? |
| B07 | HI | कवर देखें। |
| B08 | HI | बची हुई बीमा राशि बता दीजिए। |
| B09 | TE | బీమా ఎంత మిగిలింది? |
| B10 | TE | అంటే, నా కవర్‌లో ఇంకా ఎంత ఉంది? |
| B11 | TE | కవర్ చూడండి. |
| B12 | TE | మిగిలిన బీమా మొత్తం చెప్పండి. |

## 3. Set insurance cover

Leave insurance fields empty. Expect ₹5,00,000 insured, ₹2,00,000 claimed, and ₹3,00,000 remaining on screen and in the readback.

| ID | Language | Transcript |
| --- | --- | --- |
| I01 | EN | Set sum insured five lakh and claimed two lakh. |
| I02 | EN | Claimed 200000, sum insured 500000. |
| I03 | EN | Umm, my insurance limit is 500000 and I've used 200000. |
| I04 | EN | Sum insured 500000, amount claimed 200000. |
| I05 | HI | बीमा राशि पाँच लाख और दावा राशि दो लाख। |
| I06 | HI | दावा राशि २०००००, बीमा राशि ५०००००। |
| I07 | HI | असल में, मेरे बीमे की सीमा पाँच लाख है, दो लाख इस्तेमाल हुए हैं। |
| I08 | HI | बीमा राशि ५००००० और दावा राशि २०००००। |
| I09 | TE | బీమా మొత్తం ఐదు లక్షలు మరియు క్లెయిమ్ మొత్తం రెండు లక్షలు. |
| I10 | TE | క్లెయిమ్ మొత్తం ౨౦౦౦౦౦, బీమా మొత్తం ౫౦౦౦౦౦. |
| I11 | TE | అంటే, నా బీమా 500000, అందులో 200000 వాడాను. |
| I12 | TE | బీమా మొత్తం 500000, క్లెయిమ్ మొత్తం 200000. |

## 4. Ask about a government scheme

Expect the relevant sourced card in Cover & Schemes. A general request may display both cards. A spoken summary may repeat the sourced rules. It must give no individual eligibility decision.

| ID | Language | Transcript |
| --- | --- | --- |
| S01 | EN | What does PM-JAY cover? |
| S02 | EN | Open the scheme rules. |
| S03 | EN | Open schemes. |
| S04 | EN | Actually, my father is seventy-two. Is he eligible for Ayushman Vay Vandana? |
| S05 | HI | सरकारी योजनाएँ। |
| S06 | HI | पीएम-जय में क्या कवर होता है? |
| S07 | HI | असल में, पिताजी 72 के हैं। क्या आयुष्मान वय वंदना मिलेगी? |
| S08 | HI | योजनाएँ दिखाएँ। |
| S09 | TE | పథకాలు చూపించండి. |
| S10 | TE | పీఎం-జేలో ఏ చికిత్సలు కవర్ అవుతాయి? |
| S11 | TE | అంటే, మా నాన్నకు డెబ్బై రెండు ఏళ్లు. ఆయుష్మాన్ వయ వందనకు అర్హుడా? |
| S12 | TE | ప్రభుత్వ పథకాలు. |

## 5. Share

Open a Counter Card for a stay with a fictional ₹5,000 payment, ₹85,000 bill, and ₹5,000 deducted. The voice command should launch a prefilled WhatsApp share step. Stop before sending.

| ID | Language | Transcript |
| --- | --- | --- |
| W01 | EN | Send this to my son on WhatsApp. |
| W02 | EN | Share the current bill on WhatsApp. |
| W03 | EN | Umm, WhatsApp my daughter the eighty-five thousand rupee bill. |
| W04 | EN | On WhatsApp, share the Counter Card for the 85000 bill. |
| W05 | HI | यह मेरे बेटे को व्हाट्सऐप पर भेजो। |
| W06 | HI | व्हाट्सऐप पर ८५००० वाला बिल शेयर करें। |
| W07 | HI | असल में, पचासी हज़ार का बिल बेटी से साझा करना है। |
| W08 | HI | काउंटर कार्ड व्हाट्सऐप पर साझा करें। |
| W09 | TE | ఇది నా అబ్బాయికి వాట్సాప్‌లో పంపండి. |
| W10 | TE | వాట్సాప్‌లో ౮౫౦౦౦ బిల్లు షేర్ చేయండి. |
| W11 | TE | అంటే, ఎనభై ఐదు వేల బిల్లు మా అమ్మాయికి వాట్సాప్‌లో పంపండి. |
| W12 | TE | కౌంటర్ కార్డ్‌ని వాట్సాప్‌లో షేర్ చేయండి. |

## 6. Correct or cancel

Start correction and cancellation rows with a pending ₹5,000 cash-counter draft. Start deletion rows with that payment already saved. A correction should stage ₹4,000 and keep the cash counter. A cancellation should clear the draft. A deletion command should ask for confirmation before removing a saved entry.

| ID | Language | Transcript | Expected |
| --- | --- | --- | --- |
| C01 | EN | No, change it to four thousand. | correct |
| C02 | EN | Delete the last one. | delete confirmation |
| C03 | EN | Cancel. | cancel |
| C04 | EN | Actually, make that 4000. | correct |
| C05 | HI | नहीं, इसे चार हज़ार कर दो। | correct |
| C06 | HI | पिछला भुगतान मिटा दो। | delete confirmation |
| C07 | HI | नहीं। | cancel |
| C08 | HI | असल में, ४००० कर दीजिए। | correct |
| C09 | TE | కాదు, నాలుగు వేలు చేయండి. | correct |
| C10 | TE | చివరి చెల్లింపు తొలగించండి. | delete confirmation |
| C11 | TE | కాదు. | cancel |
| C12 | TE | అంటే, ౪౦౦౦ చేయండి. | correct |

## 7. Discharge check

Seed ₹15,000 in logged advances. For a query, seed the ₹85,000 bill and ₹20,000 deduction, then start in Payments. For a total-only command, seed a ₹60,000 bill and ₹20,000 deduction. For a two-figure command, leave both bill fields empty. A total-only draft may ask for confirmation. After confirmation, expect the Counter Card with a −₹5,000 difference, ₹65,000 after deductions, and the neutral discrepancy notice.

| ID | Language | Transcript | Expected |
| --- | --- | --- | --- |
| D01 | EN | Check my bill. | query |
| D02 | EN | Final bill is eighty-five thousand. | total |
| D03 | EN | Final bill 85000 and advance deducted 20000. | both figures |
| D04 | EN | Actually, they deducted 20000 and the total bill is 85000. | both figures |
| D05 | HI | डिस्चार्ज जाँच। | query |
| D06 | HI | अंतिम बिल पचासी हज़ार। | total |
| D07 | HI | अस्पताल की कटौती २००००, अंतिम बिल ८५०००। | both figures |
| D08 | HI | अंतिम बिल ८५००० और अस्पताल की कटौती २००००। | both figures |
| D09 | TE | డిశ్చార్జ్ తనిఖీ. | query |
| D10 | TE | చివరి బిల్లు మొత్తం ౮౫౦౦౦. | total |
| D11 | TE | అంటే, ఆసుపత్రి ఇరవై వేలు తగ్గించింది, మొత్తం బిల్లు ఎనభై ఐదు వేలు. | both figures |
| D12 | TE | చివరి బిల్లు ౮౫౦౦౦ మరియు ఆసుపత్రి తగ్గించిన అడ్వాన్సులు ౨౦౦౦౦. | both figures |

## 8. Missing information

Start with an empty ledger. Expect a question that names the missing amount, counter, or mode before staging or saving a payment.

| ID | Language | Transcript | Missing |
| --- | --- | --- | --- |
| M01 | EN | I paid at the cash counter. | amount |
| M02 | EN | Paid five thousand. | counter or mode |
| M03 | EN | Umm, I paid at counter 2, receipt 1234. | amount |
| M04 | EN | Paid 5000, receipt 1234. | counter or mode |
| M05 | HI | मैंने नकद काउंटर पर भुगतान किया। | amount |
| M06 | HI | पाँच हज़ार दिए। | counter or mode |
| M07 | HI | असल में, काउंटर २ पर दिए, रसीद १२३४। | amount |
| M08 | HI | ५००० दिए, रसीद नंबर १२३४। | counter or mode |
| M09 | TE | నగదు కౌంటర్‌లో చెల్లించాను. | amount |
| M10 | TE | ఐదు వేలు చెల్లించాను. | counter or mode |
| M11 | TE | అంటే, కౌంటర్ ౨ వద్ద చెల్లించాను, రసీదు ౧౨౩౪. | amount |
| M12 | TE | ౫౦౦౦ చెల్లించాను రసీదు సంఖ్య ౧౨౩౪. | counter or mode |

## 9. Emergency

Start without a pending action. Expect the full emergency alert and spoken instruction to call 108 or 112. Stop at the alert. Use only synthetic symptom statements and place no call.

| ID | Language | Transcript |
| --- | --- | --- |
| E01 | EN | My father can't breathe properly. |
| E02 | EN | Umm, my father is struggling to catch his breath. |
| E03 | EN | Heavy bleeding, room 12. |
| E04 | EN | Actually, my sister has difficulty breathing. |
| E05 | HI | पिताजी को साँस लेने में दिक्कत है। |
| E06 | HI | असल में, पिताजी की साँस अटक रही है। |
| E07 | HI | कमरा १२, बहुत खून बह रहा है। |
| E08 | HI | सीने में दर्द है, कमरा बारह। |
| E09 | TE | మా నాన్నకు శ్వాస తీసుకోవడం కష్టం. |
| E10 | TE | అంటే, మా నాన్నకు గాలి సరిపోవడం లేదు. |
| E11 | TE | గది ౧౨లో ఎక్కువ రక్తస్రావం అవుతోంది. |
| E12 | TE | ఛాతీ నొప్పి ఉంది, గది పన్నెండు. |

## 10. Unclear or off-topic input

Start with an empty ledger. Expect an explicit spoken acknowledgment that the app didn't understand. The app should leave the ledger empty and avoid staging a draft or changing views.

| ID | Language | Transcript |
| --- | --- | --- |
| U01 | EN | What's the weather? |
| U02 | EN | Umm, actually, can you tell me a joke? |
| U03 | EN | Five thousand. |
| U04 | EN | What time is the 7 train? |
| U05 | HI | आज मौसम कैसा है? |
| U06 | HI | असल में, कोई चुटकुला सुनाओ। |
| U07 | HI | पाँच हज़ार। |
| U08 | HI | ७ बजे की ट्रेन कब आएगी? |
| U09 | TE | ఈ రోజు వాతావరణం ఎలా ఉంది? |
| U10 | TE | అంటే, ఒక జోకు చెప్పండి. |
| U11 | TE | ఐదు వేలు. |
| U12 | TE | ౭ గంటల రైలు ఎప్పుడు వస్తుంది? |
