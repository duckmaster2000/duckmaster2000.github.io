from tables import cleaning

rules(imports=["numpy", "pandas"])

EXAMPLE = """\
match_id,home_team,away_team,competition,home_score,away_score,attendance,match_date
M25,Guest Eleven,river hawks, League,5,2, ,2025-01-28
M30,  river hawks ,  guest eleven ,Cup,5,3,8658,2025-07-04
M49,Silver Owls,Silver Owls, League,--,--,7619,2025-03-22
M11, River Hawks,river hawks,Cup ,0,0,5613,2025-04-21
M48,Blue Comets,  river hawks ,  league ,2,3,,2025-06-23
M17,Blue Comets,River Hawks ,League ,-1,-2,,
M18,SILVER OWLS,SILVER OWLS,league,4,2,7646,2025-06-27
M48,Blue Comets,  river hawks ,  league ,2,3,,2025-06-23
M6,  guest eleven ,blue comets,Cup,-1,4,2936,2025-04-02
"""

LOOKUP = """\
team,city,conference
River Hawks,Ashford,East
Blue Comets,Carlow,West
Silver Owls,Elmwood,North
"""

cleaning(("matches", "matches.csv"), ("teams", "teams.csv"), "match_id", EXAMPLE, LOOKUP,
         part_a=["rows", "distinct home teams", "duplicate copies", "home scores that are not numbers", "% of rows with no attendance", "home teams not in the lookup"],
         part_c=["matches", "imputed attendances", "mean total score", "home conference with the most home wins", "competition with the highest mean attendance", "% of matches that are draws"],
         by="match_date, then match_id, as text")
