from django.db import migrations


def protect_audit(apps, schema_editor):
    if schema_editor.connection.vendor == "postgresql":
        schema_editor.execute("""
            CREATE FUNCTION caseflow_audit_append_only() RETURNS trigger AS $$
            BEGIN
                RAISE EXCEPTION 'Audit events are append-only';
            END;
            $$ LANGUAGE plpgsql;
            CREATE TRIGGER caseflow_audit_immutable
            BEFORE UPDATE OR DELETE ON cases_auditevent
            FOR EACH ROW EXECUTE FUNCTION caseflow_audit_append_only();
        """)


def unprotect_audit(apps, schema_editor):
    if schema_editor.connection.vendor == "postgresql":
        schema_editor.execute("DROP TRIGGER caseflow_audit_immutable ON cases_auditevent; DROP FUNCTION caseflow_audit_append_only();")


class Migration(migrations.Migration):
    dependencies = [("cases", "0001_initial")]
    operations = [migrations.RunPython(protect_audit, unprotect_audit)]
