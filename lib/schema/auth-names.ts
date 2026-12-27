// What an account's sign-in name and a group's name look like, apart from the
// rest of lib/schema/auth.ts so the permission sets (#1183) can hold a group
// to it and be part of `auth` too.
export const USER_ID_PATTERN = /^[a-z0-9][a-z0-9._-]{0,63}$/;
