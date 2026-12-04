/**
 * Feature flags (3.1 streamlining). Khmer Live is a specialised translator; office-productivity
 * features overlap with the owner's separate PDF Meeting Assistant and are ARCHIVED here: the code
 * stays (tested, so it can return), but it is not routed, shown, or run in the background.
 * Saved data of archived features (calendar events, briefings, assistant answers) is never deleted;
 * documents of those kinds still open from the library.
 *
 * Do not turn one back on without the owner's request.
 */
export const FEATURES = {
  /** standalone calendar, appointments, tasks, deadline reminders (src/calendar, screens/Calendar) */
  calendar: false,
  /** daily / weekly intelligence briefings (src/intel/briefing, screens/Briefing) */
  briefings: false,
  /** AI questions about previous meetings + the general-purpose assistant (screens/Assistant) */
  meetingAssistant: false,
  /** multi-meeting and briefing reports (docs/reports.ts) — never had a UI; listed for completeness */
  adminReports: false,
  /** the "action items" export template (task management); minutes, summary, transcript stay */
  actionItemsTemplate: false,
} as const;
