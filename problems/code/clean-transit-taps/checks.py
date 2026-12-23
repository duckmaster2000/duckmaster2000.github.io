from tables import cleaning

rules(imports=["numpy", "pandas"])

EXAMPLE = """\
event_id,station,route_code,rider_category,passengers,fare,event_time
E61,Central,T6,MEMBER,1,13.68,2025-07-05 01:15
E49,pop up stop,T1,Adult ,,,2025-05-03 02:30
E61,Central,T6,MEMBER,1,13.68,2025-07-05 01:15
 E18,Pop Up Stop ,T1,Member,N/A,unknown,2025-07-24 00:15
E33,Pop Up Stop,T7,,1,6.11,2025-01-16 01:30
E16,Harbour Front,T1,Member ,6,9.57,2025-01-13 23:15
E9,  harbour front ,T1,Member,2,,2025-09-14 16:15
E58,Central,T8 ,MEMBER,2,,2025-09-06 21:30
E64,lake road,T7,Adult,6,11.46,2025-09-19 05:00
"""

LOOKUP = """\
station,district,station_type
Central,Downtown,Metro
Harbour Front,Waterside,Ferry
Lake Road,Suburbs,Tram
"""

cleaning(("events", "tap_events.csv"), ("stations", "stations.csv"), "event_id", EXAMPLE, LOOKUP,
         part_a=["rows", "distinct station names", "duplicate copies", "passenger counts that are not numbers", "% of rows with no fare", "stations not in the lookup"],
         part_c=["events", "imputed fares", "total passengers", "district with the most passengers", "mean fare per passenger of members", "% of events that are LargeGroup"],
         by="event_time, then event_id, as text")
