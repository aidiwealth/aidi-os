-- TAGroup is now The Aidi Group. Saved billing settings (issuer name and invoice legal footer) that still say TAGroup are
-- updated for future documents. Invoices and agreements already issued keep the wording they were issued with.
UPDATE core.organizations
   SET settings = replace(settings::text, 'TAGroup', 'The Aidi Group')::jsonb
 WHERE settings::text LIKE '%TAGroup%';
