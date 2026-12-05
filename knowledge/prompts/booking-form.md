---
section: booking-form
title: Booking
sources:
  - https://21st.dev/community/components/s/form
  - https://21st.dev/@kevingirelli/components/contact-form.md
  - https://21st.dev/@clevision/components/shadcn-studio-form-layout-02.md
  - https://21st.dev/@prebuiltui/components/form-1/simple-contact-us-form.md
components:
  - Contact Form (Kevin Girelli)
  - Form layout 02 (shadcn studio)
  - Simple contact us form (PrebuiltUI)
when: The page has somewhere real to store an answer, or the business's phone and email are the route instead.
prevents: A mailto: action dressed as a form, invented appointment slots, a form that looks like booking and stores nothing.
---

# Booking

A form is a form only when its answers land somewhere. Until the store exists, booking is the
business's own phone and email as routes with one sentence saying they answer both. Never a mailto:
action styled as a form, never a slot we invented, never a "we will confirm" nobody will send.

Modelled on Contact Form and Form layout 02: labels above fields, one column, a real submit.

Prompt:

> Build a booking form that posts to {{endpoint}}. Fields: {{fields}}. Every field labelled, phone
> type="tel", email type="email". Success names what was sent and where. Failure shows the error and
> the business's phone. No slot the data lacks. If {{endpoint}} is empty, render phone and email routes
> and no form at all.
