import { Student } from '../../types';

export const isPolicyCompliantPassword = (value: string) => /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d).{8,}$/.test(value);

const buildLastNamePrefix4 = (lastNameValue: unknown) => {
  const sanitized = String(lastNameValue || 'Learner').replace(/[^a-zA-Z]/g, '') || 'Learner';
  const fourLetters = (sanitized.length >= 4 ? sanitized : `${sanitized}xxxx`).slice(0, 4);
  return `${fourLetters.charAt(0).toUpperCase()}${fourLetters.slice(1, 4).toLowerCase()}`;
};

export const createPolicyPassword = (learner: Student) => {
  const prefix = buildLastNamePrefix4(learner.lastName);
  const digitSegment = String(learner.lrn || '')
    .replace(/\D/g, '')
    .slice(-4)
    .padStart(4, '0');
  return `${prefix}${digitSegment}`;
};

export const createUniquePolicyPassword = (learner: Student, used: Set<string>) => {
  const base = createPolicyPassword(learner);
  if (!used.has(base)) {
    used.add(base);
    return base;
  }

  const prefix = base.slice(0, 4);
  const baseNum = Number.parseInt(base.slice(4), 10) || 0;
  for (let offset = 1; offset < 10000; offset += 1) {
    const candidateDigits = String((baseNum + offset) % 10000).padStart(4, '0');
    const candidate = `${prefix}${candidateDigits}`;
    if (isPolicyCompliantPassword(candidate) && !used.has(candidate)) {
      used.add(candidate);
      return candidate;
    }
  }

  return base;
};

export const createResetVariantPassword = (learner: Student) => {
  const prefix = buildLastNamePrefix4(learner.lastName);
  const currentDigits = String(learner.lrn || '')
    .replace(/\D/g, '')
    .slice(-4)
    .padStart(4, '0');

  let nextDigits = String(Math.floor(Math.random() * 10000)).padStart(4, '0');
  if (nextDigits === currentDigits) {
    nextDigits = String((Number.parseInt(currentDigits, 10) + 137) % 10000).padStart(4, '0');
  }
  return `${prefix}${nextDigits}`;
};

export const buildMicrosoftUsername = (learner: Student) => {
  const safeCompact = (value: string) =>
    value
      .toLowerCase()
      .trim()
      .replace(/[^a-z0-9]+/g, '');

  const first = safeCompact(learner.firstName || 'learner');
  const last = safeCompact(learner.lastName || 'user');
  return `${first}.${last}@lr.leonnhs.edu.ph`;
};

export const groupLearnersByGender = (sectionLearners: Student[]) => {
  const normalizeGender = (value: string | undefined | null) => {
    const normalized = String(value || '').trim().toLowerCase();
    if (normalized === 'male') return 'Male';
    if (normalized === 'female') return 'Female';
    return 'Other';
  };

  const grouped: Record<'Male' | 'Female' | 'Other', Student[]> = {
    Male: [],
    Female: [],
    Other: [],
  };

  sectionLearners.forEach((learner) => {
    grouped[normalizeGender(learner.gender)].push(learner);
  });

  (Object.keys(grouped) as Array<keyof typeof grouped>).forEach((key) => {
    grouped[key].sort((a, b) =>
      `${a.lastName || ''}, ${a.firstName || ''}`.toUpperCase().localeCompare(`${b.lastName || ''}, ${b.firstName || ''}`.toUpperCase()),
    );
  });

  return grouped;
};
