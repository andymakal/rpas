/**
 * Call guide for the review-scheduling call (today, a 1035 review candidate):
 * what to say once the customer picks up. Shown by the shared CallGuide Lego
 * under "Reached". Wording from Bob, 2026-12-18.
 *
 * {first_name} is the customer's first name; {sender_name} is the caller's. The
 * appointment options in the close ("[Option 1]", "[Option 2]") are left for
 * the caller to fill from the producer's calendar as they speak.
 *
 * Client-safe data; no imports beyond types and the shared interpolate.
 */
import type { CallGuideContent } from '@/components/workflow'
import { interpolate } from '@/lib/templates'

const GUIDE: CallGuideContent = {
  talkingPoints: [
    {
      heading: 'Introduction',
      points: [
        'Introduce yourself and Allstate Financial Services.',
        'Confirm you\u2019re speaking with the policyholder.',
        'Explain that you\u2019re calling about their existing life insurance policy.',
      ],
    },
    {
      heading: 'Why we\u2019re calling',
      points: [
        'We\u2019re reviewing older life insurance policies.',
        'Interest rates and insurance costs have changed over the years.',
        'We\u2019re finding that some policies may not last as long as originally expected, even when all scheduled premiums have been paid.',
      ],
    },
    {
      heading: 'Purpose of the review',
      points: [
        'Determine how the policy is currently performing.',
        'Determine how long coverage is projected to last.',
        'Evaluate whether current premiums are sufficient.',
        'Identify opportunities to improve coverage, guarantees or benefits.',
        'Confirm whether the existing policy remains their best option.',
      ],
    },
    {
      heading: 'Why now?',
      points: [
        'Age, health and accumulated cash value can affect available options.',
        'Addressing potential concerns earlier provides greater flexibility.',
        'No immediate decision is necessary.',
      ],
    },
    {
      heading: 'Set the appointment',
      points: [
        'Offer two available appointment times.',
        'Confirm the appointment and preferred contact method.',
      ],
    },
  ],
  objective: 'Schedule the review.',
  script: [
    {
      heading: 'Introduction',
      lines: [
        { say: 'Hi {first_name}, this is {sender_name} with Allstate Financial Services. How are you today?' },
        { pause: 'Allow the customer to respond.' },
        { say: 'I\u2019m calling regarding your existing life insurance policy. Do you have a minute for me to explain why I\u2019m calling?' },
      ],
    },
    {
      heading: 'Reason for the call',
      lines: [
        { say: 'We\u2019re currently reviewing some of our older life insurance policies, and one of the things we\u2019re finding is that even when customers have made all their scheduled premium payments, their coverage may not last as long as they originally expected.' },
        { say: 'Over the years, changes in interest rates and insurance costs can affect how these policies perform.' },
        { say: 'When was the last time someone sat down with you and actually reviewed how your policy is performing?' },
        { pause: 'Allow the customer to respond.' },
      ],
    },
    {
      heading: 'Purpose of the review',
      lines: [
        { say: 'What we\u2019d like to do is take a look at your existing policy, show you how it\u2019s performing today, how long your coverage is projected to last and whether your current premium is sufficient to accomplish what you originally intended.' },
        { say: 'We\u2019d also like to see whether there are any opportunities to improve your coverage or benefits using the value you\u2019ve already accumulated.' },
        { say: 'We may find that what you have is still your best option, and if that\u2019s the case, we\u2019ll tell you that.' },
      ],
    },
    {
      heading: 'Importance of acting now',
      lines: [
        { say: 'The reason we\u2019re reaching out now is that your age, health and the value you\u2019ve accumulated in your policy can all affect what options are available to you.' },
        { say: 'It\u2019s always better to have that conversation while you still have the greatest flexibility.' },
      ],
    },
    {
      heading: 'Appointment close',
      lines: [
        { say: 'What I\u2019d like to do is schedule a time for you to sit down with one of our financial specialists and go through everything.' },
        { say: 'Would mornings or afternoons generally work better for you?' },
        { pause: 'Allow the customer to respond.' },
        { say: 'I have [Option 1] or [Option 2] available. Which would work better for you?' },
      ],
    },
  ],
  responses: [
    {
      question: 'Is there something wrong with my policy?',
      answer: 'That\u2019s exactly what we want to determine. We don\u2019t want to assume there\u2019s a problem or that everything is fine without reviewing how your policy is actually performing.',
    },
    {
      question: 'I\u2019ve been paying my premiums for years.',
      answer: 'And that\u2019s exactly why we want to make sure you\u2019re getting what you expected from those payments. With certain types of life insurance, making every scheduled payment doesn\u2019t necessarily guarantee that the coverage will last a lifetime.',
    },
    {
      question: 'Are you trying to sell me something?',
      answer: 'Our first responsibility is to review what you already have. If there are alternatives that could benefit you, we\u2019ll explain them. If keeping your existing policy makes the most sense, we\u2019ll tell you that as well.',
    },
    {
      question: 'I\u2019m happy with what I have.',
      answer: 'That\u2019s good to hear. We\u2019d simply like to confirm that what you have today is still on track to accomplish what you intended when you purchased it.',
    },
    {
      question: 'I\u2019m too old to change anything.',
      answer: 'Your age is actually one of the reasons a review can be particularly valuable. Even if you never change policies, it\u2019s important to understand how long your existing coverage is projected to last and what it may cost to maintain it.',
    },
    {
      question: 'Just send me something.',
      answer: 'Absolutely. Is there anything in particular you\u2019d like us to address? We can send you some information and schedule a brief follow-up to go over it and answer any questions.',
    },
    {
      question: 'I don\u2019t have time right now.',
      answer: 'I understand. We don\u2019t need to do the review today. Let\u2019s find a time that\u2019s more convenient for you.',
    },
  ],
}

/** The review-scheduling guide with the customer's and caller's names filled in. */
export function reviewSchedulingCallGuide(vars: { first_name: string; sender_name: string }): CallGuideContent {
  const fill = (s: string) => interpolate(s, vars)
  return {
    ...GUIDE,
    script: GUIDE.script?.map((sec) => ({
      heading: sec.heading,
      lines: sec.lines.map((l) => ('say' in l ? { say: fill(l.say) } : l)),
    })),
  }
}
