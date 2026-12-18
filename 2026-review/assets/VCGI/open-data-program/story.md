---
title: Open Data Program
images:
- file: images/VCGI-11-Open-Data-Program-img-01.png
  show: true
  caption: ''
  alt: ''
- file: images/VCGI-11-Open-Data-Program-img-02.png
  show: true
  caption: ''
  alt: ''
- file: images/VCGI-11-Open-Data-Program-img-03.png
  show: true
  caption: ''
  alt: ''
---

# Open Data Program

### Vermont GIS Digital Archives Room

The [Vermont GIS Digital Archives Room](https://archives.vcgi.vermont.gov/files/VT%20GIS%20Digital%20Archives%20Room/A__readme.html) is a digital venue to which certain VCGI GIS datasets with very limited use cases are moved. In-scope datasets include datasets that have been superseded and have become antiquated. Datasets that are historical and have persisting use cases (e.g., old aerial imagery) are out-of-scope—and mostly remain available through the routine Vermont Open Geodata Portal search experience.

The Vermont GIS Digital Archives Room functions as a data basement in cyberspace. In 2026, it was linked to the Vermont Open Geodata Portal's home page to increase discoverability and better serve certain less-common use cases, such as searching for and obtaining a prior version of town boundaries or pandemic-era COVID-19 GIS data.

### VCGI Enhancements to Vermont Enhanced 911 GIS Data

In 2026, Vermont Enhanced 911 Board rolled out next-generation [address points](https://geodata.vermont.gov/datasets/13bf900a1da249aeb35b01fd86cb74e1_0/explore) and [road centerline](https://geodata.vermont.gov/datasets/6b411efd890b44fe8ede9e37aace9f25_0/explore) layers in a data structure that is based on the [National Emergency Number Association Standard for NG9-1-1 GIS Data Model](https://cdn.ymaws.com/www.nena.org/resource/resmgr/standards/standards1/NENA-STA-006.3_NG9-1-1_GIS_D.pdf).

VCGI began adding additional value-added data to these layers to help sort out differences between a point's E911 incorporated-municipality, postal-address community, and the incorporated town in which the point is located—which can differ! Historically, the possibility of something being located in two or three places at the same time has been a significant challenge when working with GIS data in Vermont.

For example, the E911 address point located at 7 The Square in Bellows Falls is attributed with Bellows Falls as the E911 incorporated municipality (a village in this case), Bellows Falls as the postal community (city name for mail delivery), and Rockingham as the VCGI value-added town name—with Rockingham being the town in which the point falls when superimposed on [VCGI's Town Boundaries layer](https://geodata.vermont.gov/datasets/3f464b0e1980450e9026430a635bff0a_0/explore) (BNDHASH).

Another example is the E911 address point located at 5 Church Street in Middlesex. That point is attributed as Middlesex as the E911 incorporated municipality, Montpelier as the postal community (city name for mail delivery), and Middlesex as the VCGI value-added town name—which is the town in which the point falls when superimposed on VCGI's Town Boundaries layer. The Postal Code (Zip Code) of this point is 05602—which is a zip code that encompasses certain mail routes within and outside of the boundaries of the City of Montpelier.

Another example is the E911 address point located at 177 Reservoir Road in Waterbury, attributed as Waterbury as the incorporated municipality, Waterbury Center as the postal community (with Waterbury Center not being the name of an incorporated municipality, but rather, the name for the post-office route), and Waterbury as the VCGI value-added town name—which is the town in which the point falls when superimposed on VCGI's Town Boundaries layer.

### GIS Data Increasingly Provisioned via Cloud-Native Formats

As GIS technology progresses more into modern cloud-based systems and use of larger datasets (sometimes called big data), new data formats that plug-and-play well with cloud and big data environments are maturing.

VCGI is increasingly using those new formats (e.g., Cloud-Optimized GeoTIFF and GeoParquet)—which bring improved capabilities such as increased query efficiency and data provisioning that doesn't require middleware (direct stream from cloud to client).

### Reduction of VCGI Relational Database Management System Cost

As GIS technology continues to shift more to a cloud-computing paradigm, VCGI has less need for traditional relational database management system infrastructure (e.g., SQL Server). During 2026, as part of a long-term data-management road map that moves more data into the cloud-computing paradigm, VCGI eliminated one of its two SQL Servers; this reduces SQL Server overhead and cost. The remaining VCGI SQL Server footprint is slated for continued reduction as we move into 2027—as more than eighty datasets that remain in SQL Server are being assessed for migration to cloud-oriented workflows.
