# DS Payout Structure — Referral Payout Engine

The GitHub repository was empty at the time of integration. This initial commit adds a portable, tested referral payout calculation core as a base for the full app.

## Rules implemented
- **Customer:** 0.50% on actual disbursed customer-loan amounts from descendants within 5 customer-referral edges. Every customer is evaluated independently. Unlimited branches are included. Level 6 onward is excluded from that customer's payout.
- **DSA / Franchisee:** editable level 1–5 rates default to 1.25%, 1.00%, 0.75%, 0.50%, 0.25%. Level 6 onward pays 0.25% at every further depth. For a Franchisee, counting begins with first customer under each DSA; the DSA node itself does not consume a customer level.
- Only loans with status "disbursed" count. Loan IDs must be unique.
- Each payout line includes loan ID, customer, depth, eligible disbursement, rate and payout.
- Formula: `Disbursed Amount × Rate ÷ 100 = Payout`.

## Run
```sh
npm test
npm run check
```

The full dashboard, database integration, member administration, reports and deployment workflow are not yet part of this initial code-only commit.
