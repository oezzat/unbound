import { onboardingCompleted } from "./onboarding-completed";
import { rescheduleUser, scheduleDayRollover } from "./reschedule-user";

export const functions = [onboardingCompleted, rescheduleUser, scheduleDayRollover];
