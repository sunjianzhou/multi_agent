CREATE TABLE "distilled_conclusions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"issue_id" uuid,
	"project_id" uuid,
	"topic" text NOT NULL,
	"disagreement" text,
	"human_decision" text,
	"final_conclusion" text NOT NULL,
	"source" text NOT NULL,
	"source_agent_id" uuid,
	"source_decision_id" uuid,
	"source_record_requirement_id" uuid,
	"status" text DEFAULT 'draft' NOT NULL,
	"confirmed_by_user_id" text,
	"confirmed_at" timestamp with time zone,
	"published_at" timestamp with time zone,
	"main_agent_notified_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "distilled_conclusions_source_check" CHECK ("distilled_conclusions"."source" in ('escalation_decision', 'review_approval', 'push_conclusion', 'manual')),
	CONSTRAINT "distilled_conclusions_status_check" CHECK ("distilled_conclusions"."status" in ('draft', 'confirmed', 'published'))
);
--> statement-breakpoint
ALTER TABLE "distilled_conclusions" ADD CONSTRAINT "distilled_conclusions_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "distilled_conclusions" ADD CONSTRAINT "distilled_conclusions_issue_id_issues_id_fk" FOREIGN KEY ("issue_id") REFERENCES "public"."issues"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "distilled_conclusions" ADD CONSTRAINT "distilled_conclusions_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "distilled_conclusions" ADD CONSTRAINT "distilled_conclusions_source_agent_id_agents_id_fk" FOREIGN KEY ("source_agent_id") REFERENCES "public"."agents"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "distilled_conclusions_company_status_idx" ON "distilled_conclusions" USING btree ("company_id","status");--> statement-breakpoint
CREATE INDEX "distilled_conclusions_company_issue_idx" ON "distilled_conclusions" USING btree ("company_id","issue_id");--> statement-breakpoint
CREATE INDEX "distilled_conclusions_company_published_idx" ON "distilled_conclusions" USING btree ("company_id","published_at");