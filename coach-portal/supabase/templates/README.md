# Email templates (Supabase → Authentication → Email Templates)

Use the token-hash flow so mail scanners that pre-open links cannot burn the one-time token.
The link opens `/auth/confirm`, which shows a Continue button.

Confirm signup:   `{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=signup&next=/`
Reset password:   `{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=recovery`
Invite user:      `{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=invite&next=/`
Change email:     `{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=email_change&next=/`
