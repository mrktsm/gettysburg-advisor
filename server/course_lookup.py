"""Compatibility entry point; implementation lives in services.course_lookup."""
from server.services.course_lookup import DATABASE, get_course_details, main

if __name__ == "__main__":
    main()
