# Writing guide for project documents

Rules for `docs/technical.md` and `docs/overview.md`. They are language-neutral: write in the reader's language and apply each rule to it.

## Rules
1. **Concrete.** Name the thing, give the number: files, versions, counts, seconds, who does it. A claim without a fact behind it is cut.
2. **Short sentences.** One idea each. Over about 20 words → split it.
3. **No filler opening.** The first sentence of a section is already the content. No "This document describes", no "In today's world".
4. **No stacked buzzwords.** One precise word beats three fashionable ones. Say what the thing does, not how modern it is.
5. **Plain headings.** Words only, no emoji, no slogans.
6. **No closing recap.** When the last section is written, stop. No "In summary", no "In conclusion".
7. **Bullets only for real lists.** Steps, options and parallel items get bullets. Reasoning stays in sentences.
8. **Say what is not known.** An unknown goes to "To confirm"; a guess dressed as a fact is the worst sentence in a document.

## Before and after
Before: This document provides a comprehensive overview of the application's cutting-edge architecture.
After: The app has three modules: auth, orders and billing. Each lives in its own folder under `src/`.

Before: The system leverages a robust, scalable, AI-powered pipeline to seamlessly process user data.
After: A nightly job reads the 2,000 new orders, checks each against the stock table and writes the result to `orders.csv`.

Before: Users can easily manage their account settings in a user-friendly way.
After: A user can change their name, email and password on the Settings screen. Changing the email sends a confirmation link.

Before: In conclusion, this project is a powerful solution that will transform how teams work.
After: (delete it; the last section already said what the app does)

Before: ## 🚀 Getting Started with Our Amazing Tool!
After: ## How to run it

## For the plain-words overview
- Use the words the user would say. A code word that cannot be avoided gets one line in the glossary.
- Describe what a person sees and does: "You pick a date and the app lists free tables", not "the booking endpoint returns availability".
