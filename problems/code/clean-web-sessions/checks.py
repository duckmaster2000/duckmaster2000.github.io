from tables import cleaning

rules(imports=["numpy", "pandas"])

EXAMPLE = """\
session_id,visitor_id,landing_page,device,duration_sec,pages_viewed,converted,revenue
W71,V21,home, ,17,5,0,0.00
W18,V5,Summer Sale, Desktop,158,2,1,
 W60,V22,Old Blog,,489,7,0,
W35,V2,Home,Desktop ,,0,0,
W44,V36,Help Centre, ,301,11,1,52.97
W24,,home, Mobile,64,unknown,1,95.77
W1, ,Help Centre,DESKTOP,,2,N/A,0.00
W48,,OLD BLOG,desktop,unknown,8,0,?
 W60,V22,Old Blog,,489,7,0,
"""

LOOKUP = """\
landing_page,page_group
Home,Main
Summer Sale,Campaign
Help Centre,Support
"""

cleaning(("sessions", "sessions.csv"), ("pages", "pages.csv"), "session_id", EXAMPLE, LOOKUP,
         part_a=["rows", "distinct landing pages", "duplicate copies", "durations that are not numbers", "% of rows with no device", "landing pages not in the lookup"],
         part_c=["sessions", "imputed revenues", "conversion rate in %", "device with the highest conversion rate", "mean revenue of converted sessions", "% of sessions that are Long"])
