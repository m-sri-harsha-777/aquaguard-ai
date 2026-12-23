"""The nine water quality inputs: the single source for the form, cards and validation."""
from dataclasses import dataclass


@dataclass(frozen=True)
class Parameter:
    key: str          # column name in the training data
    label: str
    unit: str
    icon: str         # Bootstrap Icons name
    summary: str
    tooltip: str
    maximum: float    # values above this are rejected as typing mistakes
    guide: tuple      # commonly quoted (lowest, highest) guide values; shown to visitors, never used by the model

    def guide_check(self, value):
        low, high = self.guide
        return "below" if value < low else "above" if value > high else "within"

    @property
    def guide_text(self):
        low, high = self.guide
        return f"{low:g} to {high:g}" if low else f"up to {high:,g} {self.unit}"


PARAMETERS = [
    Parameter("ph", "pH", "", "droplet-half", "Acidity or alkalinity of water.",
              "Runs from 0 (acidic) to 14 (alkaline). Pure water is 7. Common guide range: 6.5 to 8.5.", 14, (6.5, 8.5)),
    Parameter("Hardness", "Hardness", "mg/L", "gem", "Calcium and magnesium concentration.",
              "Dissolved calcium and magnesium. High levels leave scale in pipes and kettles. Common guide limit: 200 mg/L.", 2000, (0, 200)),
    Parameter("Solids", "Solids (TDS)", "ppm", "layers", "Total dissolved solids.",
              "All minerals and salts dissolved in the water. Common guide limit: 1,000 ppm. "
              "The training data runs much higher.", 200000, (0, 1000)),
    Parameter("Chloramines", "Chloramines", "mg/L", "shield-plus", "Disinfectant concentration.",
              "Added to kill germs in public supplies. Common guide limit: 4 mg/L.", 100, (0, 4)),
    Parameter("Sulfate", "Sulfate", "mg/L", "box", "Sulfate concentration.",
              "Occurs naturally in minerals, soil and rock. Common guide limit: 250 mg/L.", 5000, (0, 250)),
    Parameter("Conductivity", "Conductivity", "μS/cm", "lightning-charge", "Electrical conductivity.",
              "Shows how many dissolved ions the water carries. Common guide limit: 400 μS/cm.", 20000, (0, 400)),
    Parameter("Organic_carbon", "Organic Carbon", "mg/L", "flower1", "Organic carbon concentration.",
              "Carbon from decaying natural matter and synthetic sources. "
              "Common guide limit for treated water: 2 mg/L.", 500, (0, 2)),
    Parameter("Trihalomethanes", "Trihalomethanes", "μg/L", "radioactive",
              "Disinfection by-product concentration.",
              "Forms when chlorine reacts with organic matter. Common guide limit: 80 μg/L.", 2000, (0, 80)),
    Parameter("Turbidity", "Turbidity", "NTU", "cloud-haze2", "Water cloudiness.",
              "Measures light scattered by suspended particles. Common guide limit: 5 NTU.", 1000, (0, 5)),
]
KEYS = [p.key for p in PARAMETERS]


def validate(payload):
    """Return (values, errors). Errors are keyed by parameter so the form can show them inline."""
    values, errors = {}, {}
    for p in PARAMETERS:
        raw = payload.get(p.key)
        if raw is None or (isinstance(raw, str) and not raw.strip()):
            errors[p.key] = f"Enter a value for {p.label}."
            continue
        try:
            if isinstance(raw, bool):
                raise ValueError
            number = float(raw)
        except (TypeError, ValueError, OverflowError):
            errors[p.key] = f"{p.label} must be a number."
            continue
        if not 0 <= number <= p.maximum:  # also rejects NaN and infinity
            errors[p.key] = f"{p.label} must be between 0 and {p.maximum:,g}."
            continue
        values[p.key] = number
    return values, errors
