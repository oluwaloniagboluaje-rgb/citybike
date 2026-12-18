import { z } from "zod";

const unsafeControlCharacters = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/;

function requiredLocationText(maximumLength: number) {
  return z
    .string()
    .trim()
    .min(1, "This location field is required.")
    .max(maximumLength)
    .refine((value) => !unsafeControlCharacters.test(value), {
      message: "This location field contains unsupported characters.",
    });
}

function optionalLocationText(maximumLength: number) {
  return z
    .string()
    .trim()
    .max(maximumLength)
    .refine((value) => !unsafeControlCharacters.test(value), {
      message: "This location field contains unsupported characters.",
    })
    .optional();
}

export const locationSchema = z
  .object({
    address: requiredLocationText(500),
    city: requiredLocationText(100),
    country: requiredLocationText(100).default("Nigeria"),
    state: optionalLocationText(100),
    postalCode: optionalLocationText(32),
    directions: optionalLocationText(500),
    lat: z.number().finite().min(-90).max(90).optional(),
    lng: z.number().finite().min(-180).max(180).optional(),
  })
  .refine(
    ({ lat, lng }) =>
      (lat === undefined && lng === undefined) ||
      (lat !== undefined && lng !== undefined),
    { message: "Map coordinates must be provided together." }
  );
