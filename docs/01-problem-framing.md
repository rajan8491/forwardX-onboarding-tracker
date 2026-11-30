# OnboardIQ — Stage 1: Problem Framing

**Challenge:** Customer Onboarding  
**Sector:** Retail banking (fictional organisation serving individual customers)  
**Selected focus:** AI-assisted resolution of inconsistent and ambiguous customer data  
**Research reviewed:** 30 November 2026

## 1. Context and problem discovery

Customer onboarding takes a prospective customer from initial interest to an active service relationship. The challenge brief allows digital and assisted channels, leaves the industry and business rules unspecified, and requires a focused prototype using synthetic data only [1]. We assume a retail banking setting and focus on the collection, verification and correction of customer information rather than redesigning the entire journey.

The following candidate problems address three distinct sources of friction: inconsistent information, application abandonment and failed identity authentication.

| Candidate | Affected users | Onboarding phase | Problem |
| --- | --- | --- | --- |
| **OnboardIQ — Data inconsistency and ambiguity (selected)** | Applicants and onboarding reviewers | Document submission, verification and correction | Conflicting, incomplete or ambiguous information requires clarification and may lead to repeated submissions and manual review. |
| **FlowStart — Customer abandonment (parked)** | Applicants and assisted-channel staff | Registration, document collection and interrupted sessions | Lengthy forms, excessive paperwork, repeated data entry and difficulty resuming applications may discourage completion. |
| **Failed verification — Recovery and alternative verification (parked)** | Applicants and verification staff | Identity authentication and exception recovery | Technical failures, poor biometric capture or unavailable authentication methods may prevent progression even when supplied information is consistent. |

## 2. Research evidence

### 2.1 OnboardIQ — Inconsistent and ambiguous data

- **Demographic authentication (UIDAI).** Error codes 100 and 200 identify mismatches in personal and address information, respectively. UIDAI's guidance recommends allowing customers to re-enter the relevant fields [3]. This directly establishes a mismatch-and-correction mechanism, but not its frequency or cost in banking.
- **Banking (Kotak811).** The bank's customer guidance explains that name discrepancies between Aadhaar and PAN during full KYC can result in account blocking, with updated identity evidence or accepted name-change documentation required to resolve the issue [4]. This establishes a concrete banking consequence and recovery requirement. It concerns full KYC, not a measured rate of initial application failure.
- **Telecom (SIM verification).** A consumer commission decision dated 29 July 2026 describes a replacement SIM activation dispute involving abbreviated versus expanded names. The commission recognised the need to rectify mismatched details and provide appropriate correction guidance, but dismissed the complaint because actionable service deficiency was not established [5]. This illustrates a comparable mechanism in another sector, not the prevalence of mismatches in new SIM registrations or proof of misconduct.
- **Enterprise context (HCLTech).** A published European bank case study identifies inefficient KYC processes and lengthy onboarding as operational and customer-experience challenges [6]. It supports industry relevance but does not establish that data mismatches caused those delays.

Together, these sources establish that mismatches can interrupt verification and require corrective action. They do not quantify the number of legitimate applicants affected, the resulting workload or the proportion of abandonment attributable to mismatches.

### 2.2 FlowStart — Customer abandonment

Signicat's 2026 research across nine European markets surveyed 4,050 consumers and 450 financial-services decision-makers. It reports that 60% of consumers had abandoned an online financial application. Among those who abandoned, 20% cited excessive requests for personal information and 17% cited the length of the process [7].

This is the strongest quantitative evidence among the three candidates. It is a survey-based measure of consumer experience, not an Indian application-level abandonment rate. It does not establish the contribution of channel switching or data mismatches. Secure save/resume and cross-channel handoff remain proposed responses requiring validation.

### 2.3 Failed verification — Recovery and alternative verification

UIDAI documents biometric mismatch (error 300) and technical server-side errors (930–939), with distinct recovery guidance [3]. Section 8(2)(b) of the Aadhaar Act includes provision for alternative identification in specified authentication-failure circumstances [8]. These sources establish that authentication can fail for reasons beyond inconsistent information and that recovery pathways matter. They do not establish the frequency of such failures in our fictional bank.

## 3. Selected problem and rationale

> **How might we help individual retail banking applicants and onboarding reviewers identify and resolve incomplete, inconsistent or ambiguous information across applications and supporting documents, reducing avoidable correction and review effort without weakening mandatory verification or human oversight?**

An applicant may enter a full name while a supporting document uses an abbreviation, or provide a birth date that conflicts with the document. These discrepancies require different responses: an abbreviation may need clarification, whereas a conflicting birth date requires resolution before progression. Neither establishes fraud, nor does an apparent match establish identity.

**Why OnboardIQ rather than FlowStart?** FlowStart has stronger quantitative evidence, but abandonment is an outcome with multiple contributing causes. Data inconsistency is a specific, observable source of verification friction and a plausible contributor to abandonment. OnboardIQ addresses this narrower mechanism rather than attempting to solve every cause of abandonment. Its causal contribution to abandonment remains unverified.

A four-hour build can demonstrate extraction from synthetic documents, detection of known discrepancies, grounded corrective guidance, resubmission and human review. These outcomes can be evaluated against labelled examples and a rules-only baseline. Actual conversion improvement would require customer behaviour data and usability studies. Realistic authentication recovery testing would additionally require provider responses and authorised fallback policies that are unavailable in the exercise.

The selection is based on direct evidence of the mechanism, a bounded scope, meaningful AI contribution and testability. HCLTech's industry relevance is supporting context, not the primary selection criterion. No numerical ranking or estimated business improvement is claimed.

## 4. Proposed response and scope

The prototype will accept a synthetic application and a text or text-based PDF document. An LLM will extract relevant fields into a validated schema, with supporting source excerpts and explicit missing or uncertain values. Deterministic rules will compare fields and identify conflicts. The system will offer evidence-grounded correction guidance, allow resubmission and route unresolved cases to a human reviewer.

| Alternative | Decision and rationale |
| --- | --- |
| Rules-only validation and fixed messages | Retain as baseline and fallback. Reliable for predefined checks, but limited for variable document layouts and contextual explanations. |
| Fully automated AI approval | Reject. Model output cannot establish identity, override policy or justify final approval or rejection. |
| Bounded AI extraction and guidance with deterministic checks and human review | Select. Uses AI for unstructured text and contextual guidance while keeping mandatory checks and decisions under explicit controls. |

**AI boundaries:** Treat document content as untrusted data. Validate model outputs against the schema and source excerpts; schema validity alone does not prove accuracy. Missing or unsupported values must not be invented. The model cannot alter customer records, invoke approval actions or decide eligibility. Uncertain, invalid or unavailable AI output must lead to a safe fallback or human review.

**Technology direction:** React/Vite and Tailwind CSS for the interface; Node.js and Express.js for APIs; MongoDB/Mongoose for persistence; a server-side LLM SDK or LangChain.js for extraction; Multer for bounded uploads, a Node PDF text parser for text-based PDFs and Zod for validation. JWT, role-based authorisation, resource ownership checks, restricted CORS and Helmet are planned security controls. Vitest and Supertest will support automated testing. This reflects the team's JavaScript experience. The model provider and detailed architecture will be confirmed in Stage 2.

**Out of scope:** Live KYC or Aadhaar integration, real customer data, document authenticity or fraud detection, automated approval, OCR for scanned PDFs and production-scale infrastructure. Image-only or unreadable documents will be routed for manual handling. No compliance certification is claimed.

## 5. Evidence, assumptions and uncertainties

| Classification | Statement |
| --- | --- |
| Given | Fictional individual customers, digital or assisted onboarding, synthetic data and a prototype containing UI, API, data store and AI [1]. |
| Researched | Demographic mismatches can interrupt authentication; name discrepancies can block accounts during full KYC; application abandonment is documented [3–7]. |
| Assumption | The fictional bank requires name, date of birth and address; documented correction rules and authorised reviewers are available. |
| Assumption | Text-based synthetic documents are sufficient to demonstrate the proposed workflow; no live identity provider is required. |
| Hypothesis | Grounded extraction and contextual guidance reduce avoidable rework and improve correction clarity relative to fixed messages. |
| Unknown | Mismatch prevalence, actual review effort, customer impact, institution-specific rules and the fraction of abandonment attributable to mismatches. |

### Validation and success criteria

The following are proposed evaluation criteria, not achieved results:

| Measure | Evaluation method |
| --- | --- |
| Extraction quality | Compare extracted fields and source excerpts with labelled synthetic ground truth; report field-level accuracy. |
| Mismatch detection | Report precision and recall for seeded conflicts, missing fields and ambiguous cases. |
| Correction usefulness | Compare correction completeness, clarity and completion time against rules-only messages on the same cases. |
| Safety and reliability | Require no unauthorised approval or policy bypass in the test suite; check prompt injection, unsupported values, invalid output and model failure. |

Representative cases will include a normal application, a missing field, a name variation, a conflicting date, an unreadable document and an adversarial document instruction. Record test counts, failures and limitations. Future authorised reviewer interviews, customer usability trials and aggregate funnel analysis would be needed to validate real-world impact and any reduction in abandonment.

## 6. Parked candidates and next steps

| Candidate | Why parked | Next steps |
| --- | --- | --- |
| FlowStart | Strong aggregate evidence, but broad behavioural scope; synthetic cases alone cannot establish conversion improvement. | Identify high-friction form steps, compare guided and static forms, and test secure save/resume across digital and assisted channels. |
| Failed verification | Distinct authentication and recovery problem requiring realistic provider responses and approved fallback procedures. | Map failure codes, simulate timeouts, OTP or biometric failures, and validate bounded retries and assisted alternatives with policy owners. |

Both candidates remain valuable. They are parked to protect the selected prototype's scope, not because they lack business relevance.

## 7. References

1. Organiser-provided *Hackathon Challenge: Customer Onboarding — Student Brief V3*, sections 2–5, 7–8.
2. Organiser-provided *Hackathon Submission SOP V1.1*, sections 1, 3, 7–8.
3. UIDAI, [Data and Downloads — authentication error-handling guidance](https://uidai.gov.in/en/data-and-download), error codes 100, 200, 300 and 930–939.
4. Kotak811, [Account blocked due to a name mismatch during full KYC](https://www.kotak811.bank.in/help-center/811-account/blocked-account-and-treatment-related/i-got-a-message-on-account-blocked-due-to-name-mismatch-observed-between-aadhaar-and-pan-card-submitted-during-full-kyc-procedure-what-should-i-do).
5. District Consumer Disputes Redressal Commission, Ramanathapuram, [Case DC/583/CC/8/2026](https://www.casemine.com/judgement/in/6a8ddb7cb2626f27890945d1), order dated 29 July 2026, particularly paragraphs 8–11 (reproduced by CaseMine).
6. HCLTech, [Driving KYC transformation across the enterprise for a leading European bank](https://www.hcltech.com/en-us/case-study/driving-kyc-transformation-across-the-enterprise-for-a-leading-european-bank), 21 February 2025.
7. Signicat, [Battle to Onboard 2026: The AI Reality Check](https://www.signicat.com/battle-to-onboard-2026), European survey.
8. UIDAI, [Aadhaar Act, 2016](https://uidai.gov.in/en/aadhaar-act), section 8(2)(b), current text.

Public sources reviewed on 30 November 2026. The legal and operational examples inform problem discovery; they are not a complete regulatory specification for the prototype.

---

**Submission note:** Store this document at `docs/01-problem-framing.md`, commit it, tag the commit `stage1-complete`, push the commit and tag, and share the commit link before Stage 1 ends [1]. The SOP requires a public repository, although the Student Brief allows private repositories with assessor access [1, 2]. Follow the stricter public requirement unless the organisers clarify otherwise. Do not commit credentials, real personal data or internal organiser materials.
