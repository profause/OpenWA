package openwa

// ── Health ──────────────────────────────────────────────

// HealthResponse is the /health payload.
type HealthResponse struct {
	Status    string `json:"status"`
	Timestamp string `json:"timestamp"`
	Version   string `json:"version,omitempty"`
}

// DependencyStatus is one dependency's health snapshot inside a readiness
// payload (e.g. {"mainDatabase":{"status":"up"}}).
type DependencyStatus struct {
	Status string `json:"status"`
}

// HealthReadyResponse is the /health/ready payload. Details maps a dependency
// name (e.g. "mainDatabase", "dataDatabase") to its DependencyStatus.
type HealthReadyResponse struct {
	Status  string                      `json:"status"`
	Details map[string]DependencyStatus `json:"details"`
}

// ── Auth ─────────────────────────────────────────────────

// AuthValidateResponse reports whether the API key is valid, its role, the
// engine the gateway runs, and whether the key is restricted to selected
// sessions.
type AuthValidateResponse struct {
	Valid      bool   `json:"valid"`
	Role       string `json:"role,omitempty"`
	EngineType string `json:"engineType,omitempty"`
	Scoped     bool   `json:"scoped,omitempty"`
}

// ── Template ───────────────────────────────────────────

// TemplateType is what a stored template renders to.
type TemplateType string

const (
	TemplateTypeText    TemplateType = "text"
	TemplateTypeList    TemplateType = "list"
	TemplateTypeButtons TemplateType = "buttons"
)

// TemplateListRow is one selectable row of a "list" template.
//
// ID is optional: the engine generates one when omitted.
type TemplateListRow struct {
	ID          string `json:"id,omitempty"`
	Title       string `json:"title"`
	Description string `json:"description,omitempty"`
}

// TemplateListSection is one titled group of rows of a "list" template. Title is optional only for a
// single-section list; more than one section must be titled.
type TemplateListSection struct {
	Title string            `json:"title,omitempty"`
	Rows  []TemplateListRow `json:"rows"`
}

// TemplateButton is one reply button of a "buttons" template.
//
// ID is optional: the engine generates one when omitted.
type TemplateButton struct {
	ID   string `json:"id,omitempty"`
	Body string `json:"body"`
}

// TemplateRecord is a stored message template with {{variable}} placeholders. Type is "text", "list" or
// "buttons"; ButtonText and Sections are set only for a "list" template, Buttons only for "buttons".
type TemplateRecord struct {
	ID         string                `json:"id"`
	SessionID  string                `json:"sessionId"`
	Name       string                `json:"name"`
	Type       TemplateType          `json:"type"`
	Body       string                `json:"body"`
	Header     *string               `json:"header,omitempty"`
	Footer     *string               `json:"footer,omitempty"`
	ButtonText *string               `json:"buttonText,omitempty"`
	Sections   []TemplateListSection `json:"sections,omitempty"`
	Buttons    []TemplateButton      `json:"buttons,omitempty"`
	CreatedAt  string                `json:"createdAt"`
	UpdatedAt  string                `json:"updatedAt"`
}

// CreateTemplateRequest creates a template. Name and Body required; Type defaults to "text", a
// "list" template requires ButtonText and Sections, and a "buttons" template requires Buttons.
type CreateTemplateRequest struct {
	Name       string                `json:"name"`
	Type       TemplateType          `json:"type,omitempty"`
	Body       string                `json:"body"`
	Header     string                `json:"header,omitempty"`
	Footer     string                `json:"footer,omitempty"`
	ButtonText string                `json:"buttonText,omitempty"`
	Sections   []TemplateListSection `json:"sections,omitempty"`
	Buttons    []TemplateButton      `json:"buttons,omitempty"`
}

// UpdateTemplateRequest updates a template; all fields optional.
//
// Header and Footer are pointers because an empty string is how the server is told to REMOVE them.
// As value types with `omitempty` they marshalled away, so a Go caller could never clear a header
// once set — every rendered message kept prepending the old text while the update reported success.
type UpdateTemplateRequest struct {
	Name       string                `json:"name,omitempty"`
	Type       TemplateType          `json:"type,omitempty"`
	Body       string                `json:"body,omitempty"`
	Header     *string               `json:"header,omitempty"`
	Footer     *string               `json:"footer,omitempty"`
	ButtonText *string               `json:"buttonText,omitempty"`
	Sections   []TemplateListSection `json:"sections,omitempty"`
	Buttons    []TemplateButton      `json:"buttons,omitempty"`
}

// ── Label (WhatsApp Business) ────────────────────────────────

// LabelRecord is a WhatsApp Business chat label.
type LabelRecord struct {
	ID       string `json:"id"`
	Name     string `json:"name"`
	HexColor string `json:"hexColor"`
}

// AddLabelRequest applies a label to a chat.
type AddLabelRequest struct {
	LabelID string `json:"labelId"`
}
