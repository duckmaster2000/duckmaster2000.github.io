from tables import cleaning

rules(imports=["numpy", "pandas"])

EXAMPLE = """\
appointment_id,clinic,patient_group,visit_type,wait_minutes,appointment_status,charge
A9,Bridge House , Child, Checkup,,,76.41
A48,Bridge House ,Adult,Consultation ,60,Completed,
A2,Oak Street,  child ,Checkup,13,Cancelled ,
A61,MOBILE UNIT,Adult, Checkup,1000,Cancelled,101.12
A31,  mobile unit ,adult,Checkup,?,COMPLETED,63.11
A70,Mobile Unit ,Child,Consultation,94,Cancelled ,76.15
A17,OAK STREET, Adult,consultation,9, ,34.16
A70,Mobile Unit ,Child,Consultation,94,Cancelled ,76.15
A67,BAY VIEW,Adult ,Consultation,31,Completed,161.58
"""

LOOKUP = """\
clinic,region,clinic_type
Oak Street,North,General
Bay View,South,General
Bridge House,East,General
"""

cleaning(("appointments", "appointments.csv"), ("clinics", "clinics.csv"), "appointment_id", EXAMPLE, LOOKUP,
         part_a=["rows", "distinct clinic names", "duplicate copies", "waits that are not numbers", "% of rows with no appointment_status", "clinics not in the lookup"],
         part_c=["appointments", "imputed charges", "mean wait", "region with the highest mean wait", "mean charge of consultations", "% of appointments that are cancelled"])
