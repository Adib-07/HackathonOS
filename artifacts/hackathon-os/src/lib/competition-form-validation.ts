export interface CompetitionFormState {
  name: string;
  organizer: string;
  competitionType: "unknown" | "online" | "in_person" | "hybrid";
  deadline: string;
  teamSize: number;
  trackMode: "choose" | "assigned";
  currentTrack: string;
  problemStatement: string;
  officialUrl: string;
  rulesUrl: string;
  status: "preparing" | "active";
  deliverables: string[];
  skills: string[];
}

export const initialCompetitionFormState: CompetitionFormState = {
  name: "",
  organizer: "",
  competitionType: "unknown",
  deadline: "",
  teamSize: 1,
  trackMode: "choose",
  currentTrack: "",
  problemStatement: "",
  officialUrl: "",
  rulesUrl: "",
  status: "preparing",
  deliverables: [],
  skills: [],
};

// Deliverables constraints (matching backend CompetitionInput schema)
export const DELIVERABLES_MAX_ITEMS = 50;
export const DELIVERABLES_MAX_LENGTH = 500;
export const DELIVERABLES_MIN_LENGTH = 1;

// Skills constraints (matching backend CompetitionInput schema)
export const SKILLS_MAX_ITEMS = 30;
export const SKILLS_MAX_LENGTH = 100;
export const SKILLS_MIN_LENGTH = 1;

/**
 * Parse newline-separated deliverables text into trimmed, non-empty items.
 */
export function parseDeliverables(text: string): string[] {
  return text
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);
}

/**
 * Parse comma-separated skills text into trimmed, non-empty items.
 */
export function parseSkills(text: string): string[] {
  return text
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
}

/**
 * Client-side validation for the competition creation form.
 *
 * Kept free of React and JSX so it can be unit tested directly.
 * The API re-validates the same rules with `CreateCompetitionBody`; this
 * function only exists to surface field-level messages before submitting.
 */
export function validateCompetitionForm(
  form: CompetitionFormState,
  deliverablesText?: string,
  skillsText?: string,
): Record<string, string> {
  const errors: Record<string, string> = {};

  const trimmedName = form.name.trim();
  if (!trimmedName) {
    errors.name = "Competition name is required.";
  } else if (trimmedName.length > 160) {
    errors.name = "Competition name must be 160 characters or less.";
  }

  if (!form.deadline || !form.deadline.trim()) {
    errors.deadline = "Submission deadline is required.";
  } else {
    const parsedDate = new Date(form.deadline);
    if (isNaN(parsedDate.getTime())) {
      errors.deadline = "Please enter a valid submission date and time.";
    } else if (parsedDate < new Date()) {
      errors.deadline = "Submission deadline must be in the future.";
    }
  }

  if (form.officialUrl && form.officialUrl.trim()) {
    try {
      const url = new URL(form.officialUrl.trim());
      if (!["http:", "https:"].includes(url.protocol)) {
        errors.officialUrl = "URL must start with http:// or https://.";
      }
    } catch {
      errors.officialUrl = "Please enter a valid official website URL.";
    }
  }

  if (form.rulesUrl && form.rulesUrl.trim()) {
    try {
      const url = new URL(form.rulesUrl.trim());
      if (!["http:", "https:"].includes(url.protocol)) {
        errors.rulesUrl = "URL must start with http:// or https://.";
      }
    } catch {
      errors.rulesUrl = "Please enter a valid rules document URL.";
    }
  }

  if (form.teamSize !== undefined && form.teamSize !== null) {
    const size = Number(form.teamSize);
    if (isNaN(size) || size < 1 || !Number.isInteger(size)) {
      errors.teamSize =
        "Team size must be a whole number of at least 1 person.";
    } else if (size > 100) {
      errors.teamSize = "Team size must be 100 or less.";
    }
  }

  if (form.problemStatement && form.problemStatement.length > 5000) {
    errors.problemStatement =
      "Problem statement must be 5000 characters or less.";
  }

  // Validate deliverables
  if (deliverablesText !== undefined) {
    const deliverables = parseDeliverables(deliverablesText);
    if (deliverables.length === 0) {
      errors.deliverables = "At least one required deliverable is required.";
    } else if (deliverables.length > DELIVERABLES_MAX_ITEMS) {
      errors.deliverables = `Maximum ${DELIVERABLES_MAX_ITEMS} deliverables allowed.`;
    } else {
      for (const item of deliverables) {
        if (item.length < DELIVERABLES_MIN_LENGTH) {
          errors.deliverables = "Deliverable items cannot be empty.";
          break;
        }
        if (item.length > DELIVERABLES_MAX_LENGTH) {
          errors.deliverables = `Each deliverable must be ${DELIVERABLES_MAX_LENGTH} characters or less.`;
          break;
        }
      }
    }
  }

  // Validate skills
  if (skillsText !== undefined) {
    const skills = parseSkills(skillsText);
    if (skills.length > SKILLS_MAX_ITEMS) {
      errors.skills = `Maximum ${SKILLS_MAX_ITEMS} skills allowed.`;
    } else {
      for (const item of skills) {
        if (item.length < SKILLS_MIN_LENGTH) {
          errors.skills = "Skill items cannot be empty.";
          break;
        }
        if (item.length > SKILLS_MAX_LENGTH) {
          errors.skills = `Each skill must be ${SKILLS_MAX_LENGTH} characters or less.`;
          break;
        }
      }
    }
  }

  return errors;
}
