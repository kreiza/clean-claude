from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

engine = create_engine("postgresql+psycopg://billing:billing@localhost/billing")
session = sessionmaker(bind=engine)()
