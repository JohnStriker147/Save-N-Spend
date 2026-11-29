Save'N'Spend - savable prototype (PWA)
=====================================
Run it: serve this folder over https (or http://localhost) - e.g.  python3 -m http.server 8000
then open it in Chrome on your phone and choose "Install app" / "Add to Home screen".
First load needs internet (fonts, QR library). Camera and install need https or localhost.

What works
- Sign-up with name, PIN (4-6 digits) or password, first bank account balance. Login/lock screen, auto-lock, lockout after 5 wrong tries.
- Manual bank balances, bills, credit-card routes, savings (data saved on this device).
- Scan a UPI QR (camera, photo, or pasted upi:// link) -> records "intent" -> opens your favourite app (GPay/PhonePe/Paytm/BHIM/phone chooser).
  Balance changes only when you confirm "Yes, I paid" or a bank message confirms it.
- Bank messages: with your permission, paste or share SMS text into the app; debits/credits are matched to payments (verified) or queued for one-tap add. Unmatched / no SMS -> "Needs verification" list.
- Daily end-of-day check: type each bank balance, see differences, add the missing payment or adjust. Home shows a card when due; optional notification while the app is open.
- Backup / restore (JSON) in Profile.

Honest limits
- A web app CANNOT read your SMS inbox by itself. Use Share -> Save'N'Spend from your messages app (Android), paste, or wrap the app natively (Capacitor) and call window.ingestSms(text) from an SMS listener.
- Reminders cannot fire when the app is fully closed.
- UPI deep links (tez://, phonepe://, paytmmp://) are untested on real phones; "any app" (upi://pay) is the safest choice. Some apps block pre-filled payments to individuals.
- Login is local only: it keeps people out of the screen but does not encrypt stored data. Clearing browser data erases everything - keep backups.
- The app never moves money.
