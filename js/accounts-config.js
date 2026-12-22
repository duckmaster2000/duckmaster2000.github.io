// The Supabase project that keeps accounts, shared folders and suggestions (set up: supabase/README.md).
// Both values are meant to be public: the project's URL (without /rest/v1/) and its publishable ("anon") key,
// from Supabase's Project Settings -> API. What anyone can read or change is decided by the rules in supabase/schema.sql.
// While they are empty, the site works without accounts, as before.
window.PREP_ACCOUNTS = window.PREP_ACCOUNTS || {
  url: 'https://ngxywhzqdadfjahhkvjr.supabase.co',
  anonKey: 'sb_publishable_shnZ9Ewh1vs8dBCdlARrBQ_ioLaqXpJ'
};
