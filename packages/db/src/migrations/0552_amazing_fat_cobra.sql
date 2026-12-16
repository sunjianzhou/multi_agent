CREATE TABLE "decision_routing_policies" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"project_id" uuid,
	"issue_id" uuid,
	"reviewer_agent_id" uuid NOT NULL,
	"implementer_agent_id" uuid,
	"frozen_spec_document_key" text DEFAULT 'frozen_spec' NOT NULL,
	"escalation_allowed" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "frozen_spec_approvals" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"issue_id" uuid NOT NULL,
	"document_key" text NOT NULL,
	"revision_id" uuid NOT NULL,
	"approved_by_user_id" text NOT NULL,
	"source" text NOT NULL,
	"source_decision_id" uuid,
	"approved_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "frozen_spec_approvals_source_check" CHECK ("frozen_spec_approvals"."source" in ('initial', 'escalation_decision'))
);
--> statement-breakpoint
ALTER TABLE "decision_routing_policies" ADD CONSTRAINT "decision_routing_policies_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "decision_routing_policies" ADD CONSTRAINT "decision_routing_policies_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "decision_routing_policies" ADD CONSTRAINT "decision_routing_policies_issue_id_issues_id_fk" FOREIGN KEY ("issue_id") REFERENCES "public"."issues"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "decision_routing_policies" ADD CONSTRAINT "decision_routing_policies_reviewer_agent_id_agents_id_fk" FOREIGN KEY ("reviewer_agent_id") REFERENCES "public"."agents"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "decision_routing_policies" ADD CONSTRAINT "decision_routing_policies_implementer_agent_id_agents_id_fk" FOREIGN KEY ("implementer_agent_id") REFERENCES "public"."agents"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "frozen_spec_approvals" ADD CONSTRAINT "frozen_spec_approvals_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "frozen_spec_approvals" ADD CONSTRAINT "frozen_spec_approvals_issue_id_issues_id_fk" FOREIGN KEY ("issue_id") REFERENCES "public"."issues"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "frozen_spec_approvals" ADD CONSTRAINT "frozen_spec_approvals_revision_id_document_revisions_id_fk" FOREIGN KEY ("revision_id") REFERENCES "public"."document_revisions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "frozen_spec_approvals" ADD CONSTRAINT "frozen_spec_approvals_source_decision_id_decisions_id_fk" FOREIGN KEY ("source_decision_id") REFERENCES "public"."decisions"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "decision_routing_policies_project_uq" ON "decision_routing_policies" USING btree ("project_id") WHERE "decision_routing_policies"."project_id" IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "decision_routing_policies_issue_uq" ON "decision_routing_policies" USING btree ("issue_id") WHERE "decision_routing_policies"."issue_id" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "decision_routing_policies_company_idx" ON "decision_routing_policies" USING btree ("company_id");--> statement-breakpoint
CREATE INDEX "frozen_spec_approvals_issue_doc_idx" ON "frozen_spec_approvals" USING btree ("company_id","issue_id","document_key","approved_at");