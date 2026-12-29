---
layout: home

hero:
  name: webmcp-testkit
  text: Test WebMCP tools in memory and in the browser
  tagline: Register your application tools, call them with JSON inputs, and check the results and side effects in your test runner.
  image:
    src: /logo.svg
    alt: webmcp-testkit
  actions:
    - theme: brand
      text: Get started
      link: /guide/
    - theme: alt
      text: Browse examples
      link: /guide/examples

features:
  - title: Validate inputs and outputs
    details: Check inputs before callbacks run and validate results against an optional output schema using JSON Schema 2020-12.
    link: /api/validation
    linkText: Check validation errors
  - title: Isolate concurrent tests
    details: Each test gets its own registry and call history, so concurrent tests can register tools with the same name.
    link: /guide/runners
    linkText: Choose a runner
  - title: Test the tool lifecycle
    details: Observe registration and removal, cancel calls, and catch unfinished work at teardown.
    link: /contributing/architecture
    linkText: Explore the architecture
---
