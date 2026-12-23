from tables import cleaning

rules(imports=["numpy", "pandas"])

EXAMPLE = """\
activity_id,learner_id,course,activity_type,watch_minutes,completion_pct,device
 C15,U33,pilot course,Quiz,18,,Phone
C14,U4,Intro To Python,Video,26, ,LAPTOP
C36,U45,linear algebra,QUIZ,26,100,PHONE
C12,U34, Intro To Python,video,,,laptop
C4 ,U3,Pilot Course,quiz,abc,100, Phone
C32,U21,Pilot Course,VIDEO,28,22,
C18,U33,INTRO TO PYTHON,Video,98,81,
C12,U34, Intro To Python,video,,,laptop
C29,U44,  pilot course ,Video,10,-5,
"""

LOOKUP = """\
course,subject_area,difficulty
Intro To Python,Computing,Beginner
Linear Algebra,Mathematics,Intermediate
Creative Writing,Humanities,Beginner
"""

cleaning(("activity", "activity.csv"), ("courses", "courses.csv"), "activity_id", EXAMPLE, LOOKUP,
         part_a=["rows", "distinct course names", "duplicate copies", "watch times that are not numbers", "% of rows with no device", "courses not in the lookup"],
         part_c=["activity rows", "imputed completions", "distinct learners", "subject area with the highest mean completion", "mean watch_minutes of completed rows", "% of rows that are Extended"])
