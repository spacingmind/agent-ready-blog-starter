# Blog style guide

This file is the default voice and structure for articles in this repository. Agents and humans should
read it before drafting or editing content. It is intentionally editable: adapt it to the site's real
audience, but keep the rules concrete.

## Voice

- **Clear and plain.** Write for a smart reader who may be new to the topic. Prefer short sentences and
  familiar words over jargon.
- **Direct, not loud.** Be confident and helpful. Avoid hype, filler, and marketing superlatives.
- **Specific.** Use concrete examples, commands, file names, and outcomes. Show what to do, not just what
  to believe.
- **Honest.** State limits, tradeoffs, and prerequisites. If something depends on configuration or context,
  say so.

## Structure

- **Answer first.** The opening paragraph should answer the reader's main question or state the article's
  value immediately. Do not start with throat-clearing.
- **Use question-style H2s where helpful.** H2s such as "How do you publish a post?" make articles easy to
  scan for humans and easy to extract for agents. Use them when they fit naturally; do not force every
  heading into a question.
- **Short paragraphs.** Keep paragraphs focused on one idea. Use lists and tables when they make comparison
  or steps clearer.
- **Concrete code examples.** When showing commands, API calls, or code, use fenced code blocks with a
  language tag. Prefer real, runnable examples over pseudocode.
- **Descriptive headings.** Headings should tell the reader what the section contains. Keep the hierarchy
  clean: the article title is the only H1; body headings start at H2.

## Language and translation

- **Natural English and natural Vietnamese.** Every locale should read like it was written for that
  audience.
- **True translations, not literal machine translations.** Preserve meaning, tone, and intent. Adapt idioms,
  examples, and phrasing so they sound natural in Vietnamese or English.
- **Keep technical terms clear.** Use the term readers expect. When a term is commonly kept in English,
  use it consistently and make the meaning clear from context.
- **Shared translation key.** English and Vietnamese versions of the same article share one
  `translation_key` and represent the same content in different locales.

## Formatting conventions

- Use Markdown for article bodies.
- Use fenced code blocks for commands, JSON, YAML, and code.
- Use descriptive link text; avoid "click here".
- Use alt text that describes what an image contributes to the article.
- **Cover images and illustrations:** use `bun run blog cover <id>` for article covers: an abstract, text-free AI background with the exact title and site logo composed over it as an HTML frame. Use an **HTML frame** (`make-illustration` + `bun run blog render`) for diagrams, flows, comparisons, architecture schematics, or any image that needs exact text — keep it self-contained, readable, and on-brand with the site's design tokens. Write descriptive alt text; never ask the AI model for text or logos, and never embed text in an AI-generated image.
- Keep frontmatter complete: title, description, locale, slug, tags, and translation key as applicable.
