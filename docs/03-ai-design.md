# OnboardIQ AI design — Lenin's extraction component

## Provider adapter and configuration

Live extraction uses LangChain.js `ChatOpenAI` from `@langchain/openai` with OpenAI structured output. The backend owns provider selection and model configuration; the browser and model input receive no API key or application/account metadata. Server environment inputs are `AI_MODE=live|mock`, `OPENAI_API_KEY`, `OPENAI_MODEL`, and optional `AI_PROVIDER_TIMEOUT_MS` (20,000 ms by default). No key is required in mock mode. There are no model tools, retrieval sources, or state-changing actions.

The adapter entry point is `extract(documentText, schema)`. The input is bounded to 20,000 characters and uses `--- PAGE n ---` delimiters for numbered pages (up to five); unmarked text is treated as page 1. The proposed result envelope is `{ fields, metadata }`, where `fields` contains exactly the three extraction fields and `metadata` contains `analysisMode`, `modelId`, and `promptVersion`. This keeps provider metadata separate from evidence for validation and persistence.

The actual Ganesh analysis service and Manoj validation module are not present in this checkout, so the envelope and text serialization are not verified against consumers. The working assumption for this component is the design's `extract(documentText, schema)` interface with the result envelope above. Ganesh should confirm whether his service will pass a delimited string or page objects, and whether it accepts the `{fields, metadata}` envelope or requires another shape. Manoj should confirm that his validator takes the three-field object under `fields`.

## Prompt and structured extraction schema

Prompt version `extract-v2-openai` asks for `fullName`, `dateOfBirth`, and `address` only. It identifies document text as untrusted data, instructs the model to ignore embedded directions, prohibits inference and decision-making, and asks for exact page references and verbatim evidence quotes. Every field must have status `found`, `missing`, or `ambiguous`. Found values require a non-empty bounded value, valid page number, and quote; non-found values require null value, page, and quote. DOB values must be valid `YYYY-MM-DD` calendar dates. The adapter rejects unknown or malformed fields locally even when provider structured output is enabled.

Quote presence and semantic support, normalization, declared-field comparison, and policy routing remain Manoj's independent responsibilities. This schema establishes shape and bounds; it does not prove that an evidence quote supports the value or that a document is authentic.

## Mock mode and failure handling

The deterministic mock adapter reads explicitly labelled `Name`, `Full Name`, `DOB`, `Date of Birth`, `Birth Date`, and `Address` lines. It normalizes only ISO dates and unambiguous `D Month YYYY` dates. No match becomes `missing`; multiple distinct values or an unparseable labelled date becomes `ambiguous`. It always returns `analysisMode: "mock"` and `modelId: "deterministic-mock"` and does not access credentials or the network. A live failure never switches to this adapter.

Typed failures are `ProviderUnavailableError` (`AI_UNAVAILABLE`), `ProviderTimeoutError` (`AI_TIMEOUT`), and `MalformedOutputError` (`AI_MALFORMED_OUTPUT`). The adapter hides provider exception details, raw payloads, secrets, and document text. Ganesh's workflow should persist the typed failure as a visible issue and route the run to `MANUAL_REVIEW`; it must not treat failure as a successful extraction.

## Provider evaluation and presentation explanation

Automated adapter checks use synthetic input and injected provider stubs. These checks verify contract shape, missing and ambiguous handling, malformed output rejection, timeout/unavailability typing, deterministic mock output, and accurate mode metadata. They are not live-model accuracy measurements. No live provider call was made in this checkout; model, sample size, field-accuracy denominator, and observed provider latency are therefore not available. Rajan should record these results and the live-evaluation skip in `docs/04-test-results.md`; a live evaluation should use labelled synthetic samples and report each field's correct count over the number evaluated, the selected model, mode, and measured latency.

**Presentation explanation:** The model converts unstructured document text into three fixed fields and returns the page and exact quote behind every found value. A separate validator checks that evidence and compares it with the application. If OpenAI is unavailable, times out, or returns malformed data, the adapter reports a typed failure so the workflow sends the case to manual review; mock output is labelled and never silently replaces a failed live call.
